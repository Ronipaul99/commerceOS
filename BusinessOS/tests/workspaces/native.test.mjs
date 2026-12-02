import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { authorizeHttp, authorizeWrite, createJobConsumer, releaseContext, scopeFor, signJobReference }
  from "../../packages/execution-context/dist/index.js";
import { requireExecutionContext, RequireScope } from "../../apps/api/dist/http/scoped.js";
import { apiTelemetry } from "../../apps/api/dist/observability.js";
import { CookieAuth } from "../../apps/api/dist/security/http.js";
import { WorkspaceService, workspaceRead } from "../../apps/api/dist/workspaces/service.js";
import { withWorkspaceFixture } from "./fixture.mjs";

const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const { Controller, ForbiddenException, Get, Param, Req } = requireApi("@nestjs/common");
const request = requireApi("supertest");
const origin = "https://workspace.example.test";

class ScopeProbe {
  scope(request, tenantId) {
    const scope = requireExecutionContext(request).auth;
    if (scope.tenantId !== tenantId) throw new ForbiddenException();
    return { tenantId: scope.tenantId };
  }
  setup(request) {
    return { tenantId: requireExecutionContext(request).auth.tenantId };
  }
}
Controller("api/v1/workspace-fixture")(ScopeProbe);
CookieAuth()(ScopeProbe);
for (const [method, path, access] of [
  ["scope", "tenants/:tenantId", workspaceRead],
  ["setup", "setup", { ...workspaceRead, action: "setup" }],
]) {
  const prototype = ScopeProbe.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, method);
  Get(path)(prototype, method, descriptor);
  RequireScope(access)(prototype, method, descriptor);
  Req()(prototype, method, 0);
}
Param("tenantId")(ScopeProbe.prototype, "scope", 1);

function browser(app, session) {
  const http = request(app.getHttpServer());
  function send(method, route, { body, version, key, csrf = session.csrf, headers = {} } = {}) {
    const operation = http[method]("/api/v1/" + route).set("Origin", origin).set("X-Forwarded-Proto", "https")
      .set("Cookie", session.cookie);
    if (method === "post") operation.set("X-CSRF-Token", csrf).send(body);
    if (version !== undefined) operation.set(method === "post" ? "If-Match" : "X-Workspace-Context-Version",
      method === "post" ? '"' + String(version) + '"' : String(version));
    if (key) operation.set("Idempotency-Key", key);
    for (const [name, value] of Object.entries(headers)) operation.set(name, value);
    return operation;
  }
  return {
    list: query => send("get", "me/workspaces" + (query ?? "")),
    create: (name, key, options) => send("post", "tenants", { key, body: { displayName: name }, ...options }),
    select: (membershipId, version, options) =>
      send("post", "me/active-context", { version, body: { membershipId }, ...options }),
    current: version => send("get", "tenants/current", { version }),
    send,
  };
}

async function verifyQueue(db, workspaces, actor, tenantId, switchWorkspace) {
  const redis = new URL(process.env.M0202_REDIS_URL ?? "");
  assert.equal(redis.protocol, "redis:");
  assert.equal(redis.hostname, "127.0.0.1");
  assert.ok(redis.port && !redis.username && !redis.password && !redis.search && !redis.hash);
  const { Queue, QueueEvents, Worker } = createRequire(new URL("../../apps/worker/package.json", import.meta.url))("bullmq");
  const connection = { host: redis.hostname, port: Number(redis.port), maxRetriesPerRequest: 1, connectTimeout: 1500 };
  const name = "businessos-m0202-" + randomUUID();
  const routing = { issuer: "workspace-fixture", audience: "workspace-fixture", queue: name, operation: "test-effect" };
  const executor = { kind: "service", id: "workspace-fixture", identityRef: "workspace-worker" };
  const key = createSecretKey(randomBytes(32));
  const now = Math.floor(Date.now() / 1000);
  const jobId = randomUUID(), coupledId = randomUUID();
  const correlationId = randomUUID();
  const jobs = new Map([
    [jobId, { identity: { ...routing, jobId, correlationId }, principal: executor, selection: { tenantId }, input: jobId }],
    [coupledId, { identity: { ...routing, jobId: coupledId, correlationId }, principal: actor.principal, selection: { tenantId }, input: coupledId }],
  ]);
  const proof = input => signJobReference({ ...jobs.get(input).identity, version: 1, keyId: "fixture", issuedAt: now, expiresAt: now + 240 }, key);
  await db.query("CREATE TABLE m0202_job_effects (job_id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id))");
  const consume = createJobConsumer({
    route: routing, access: workspaceRead, executor, allowDelegation: true,
    authenticateService: async () => executor,
    keyFor: async id => id === "fixture" ? key : undefined,
    loadJob: async id => jobs.get(id),
    resolve: async (principal, selection, signal) => principal.kind === "human"
      ? workspaces.resolve(principal, signal)
      : selection.tenantId === tenantId ? { principal, tenantId, active: true, revision: "fixture-1",
        grants: [{ resource: "workspace", action: "read", scope: "TENANT" }] } : undefined,
  }, async (context, id) => {
    const trusted = scopeFor(context, workspaceRead);
    await db.query("INSERT INTO m0202_job_effects(job_id,tenant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, trusted.tenantId]);
    return trusted.tenantId;
  });
  const queue = new Queue(name, { connection });
  const events = new QueueEvents(name, { connection: { ...connection, maxRetriesPerRequest: null } });
  const worker = new Worker(name, job => consume(job.data), { connection: { ...connection, maxRetriesPerRequest: null }, autorun: false });
  worker.on("error", () => {});
  events.on("error", () => {});
  let runWorker;
  try {
    await events.waitUntilReady();
    const queued = await queue.add("read", proof(jobId));
    const coupled = await queue.add("read", proof(coupledId));
    await switchWorkspace();
    const done = queued.waitUntilFinished(events, 10_000);
    const rejected = assert.rejects(coupled.waitUntilFinished(events, 10_000), { message: "Execution context denied." });
    runWorker = worker.run();
    assert.equal(await done, tenantId);
    await rejected;
    const replay = await queue.add("read", proof(jobId));
    assert.equal(await replay.waitUntilFinished(events, 10_000), tenantId);
    const effects = await db.query("SELECT tenant_id FROM m0202_job_effects");
    assert.deepEqual(effects.rows, [{ tenant_id: tenantId }]);
  } finally {
    await worker.close();
    await runWorker;
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
}

test("M02.02 native tenant creation, scoped context and worker replay", { timeout: 220_000 }, async (t) => {
  await withWorkspaceFixture({ origin, probes: [ScopeProbe], testUpgrade: true }, async (fixture) => {
    const { app, db, dbPort, identity } = fixture;
    const actor = await fixture.session();
    const peer = await fixture.session(actor.userId, false);
    const outsider = await fixture.session();
    const owner = browser(app, actor), otherSession = browser(app, peer), otherUser = browser(app, outsider);
    const workspace = new WorkspaceService(identity);
    let tenantA, tenantB, memberA, memberB;

    await t.test("M022-01/04 create only as verified elevated owner, deduplicate in SQL, isolate sessions", async () => {
      assert.deepEqual((await owner.list()).body, { items: [], nextCursor: null, activeContext: null, contextVersion: 1 });
      assert.equal((await otherSession.create("Tenant A", "standard-draft")).status, 403);
      assert.equal((await owner.create("Tenant A", "bad-csrf", { csrf: "invalid" })).status, 403);
      assert.equal((await owner.create("   ", "invalid-name")).status, 422);
      assert.equal((await owner.create("Tenant A", "forged-actor", { body: { displayName: "Tenant A", userId: outsider.userId } })).status, 400);
      const duplicate = await Promise.all([owner.create("Tenant A", "same-key"), owner.create(" Tenant A ", "same-key")]);
      assert.deepEqual(duplicate.map(value => value.status), [201, 201]);
      assert.deepEqual(duplicate[0].body, duplicate[1].body);
      const created = duplicate[0].body;
      assert.equal(created.tenant.status, "DRAFT");
      assert.equal(created.membership.kind, "OWNER");
      tenantA = created.tenant.id;
      memberA = created.membership.id;
      const conflict = await owner.create("Changed", "same-key");
      assert.equal(conflict.status, 409);
      assert.equal(conflict.body.code, "IDEMPOTENCY_KEY_REUSE");
      const second = await owner.create("Tenant B", "distinct-key");
      assert.equal(second.status, 201);
      ({ tenant: { id: tenantB }, membership: { id: memberB } } = second.body);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM tenants")).rows[0].n, 2);
      const result = await owner.select(memberA, 1);
      assert.equal(result.status, 200);
      assert.equal(result.headers.etag, '"2"');
      assert.deepEqual(result.body, { tenantId: tenantA, membershipId: memberA, contextVersion: 2 });
      assert.equal((await owner.select(memberA, 2)).body.contextVersion, 2);
      assert.equal((await otherSession.list()).body.activeContext, null);
      assert.equal((await owner.current(2)).body.tenant.id, tenantA);
      assert.equal((await owner.current(2)).headers["cache-control"], "no-store");
    });

    await t.test("M022-02/03 distinct rights, closed selectors, safe pagination and composite references", async () => {
      const first = await owner.list("?limit=1");
      assert.equal(first.body.items.length, 1);
      assert.ok(first.body.nextCursor);
      assert.equal((await otherUser.list("?cursor=" + first.body.nextCursor)).status, 400);
      const forgedCursor = Buffer.from(JSON.stringify([actor.userId, randomUUID()])).toString("base64url");
      assert.equal((await owner.list("?cursor=" + forgedCursor)).status, 400);
      assert.equal((await owner.select(memberA, undefined)).status, 400);
      assert.equal((await otherUser.select(memberA, 1)).status, 403);
      assert.equal((await owner.select(memberA, 2, { body: { membershipId: memberA, tenantId: tenantB } })).status, 400);
      assert.equal((await owner.send("get", "tenants/current", { version: 2, headers: { "X-Tenant-Id": tenantB } })).status, 400);
      assert.equal((await owner.send("get", "tenants/current?tenantId=" + tenantB, { version: 2 })).status, 400);
      assert.equal((await owner.send("get", "workspace-fixture/tenants/" + tenantB)).status, 403);
      assert.equal((await owner.send("get", "workspace-fixture/setup")).status, 200);
      await assert.rejects(db.query("UPDATE session_workspace_contexts SET tenant_id=$2 WHERE session_id=$1",
        [actor.sessionId, tenantB]), error => error.code === "23503");
      await assert.rejects(db.query(
        "INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version) VALUES ($1,$2,$3,$4,2)",
        [outsider.sessionId, actor.userId, tenantA, memberA]), error => error.code === "23503");
      await db.query("UPDATE tenant_memberships SET kind='MEMBER',version=version+1 WHERE id=$1", [memberB]);
    });

    await t.test("M022-04/05 stale scope cannot write and queued A work cannot inherit B", async () => {
      const issued = await authorizeHttp(actor.principal, workspaceRead, workspace.resolve);
      try {
        await verifyQueue(db, workspace, actor, tenantA, async () => {
          const switched = await owner.select(memberB, 2);
          assert.equal(switched.status, 200);
          assert.equal(switched.body.contextVersion, 3);
        });
        await assert.rejects(dbPort.transaction(tx =>
          authorizeWrite(tx, issued, workspaceRead, (tx, context) => workspace.lockAuthority(tx, context.principal),
            async () => assert.fail("stale A scope reached the transaction write"))), { code: "FORBIDDEN" });
      } finally { releaseContext(issued); }
      assert.equal((await owner.current(2)).status, 409);
      assert.equal((await owner.current(3)).body.tenant.id, tenantB);
      assert.equal((await owner.send("get", "workspace-fixture/setup")).status, 403);
      const race = await Promise.all([owner.select(memberA, 3), owner.select(memberA, 3)]);
      assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
      assert.equal((await owner.current(4)).body.tenant.id, tenantA);

      const measure = async (call, status) => {
        const start = performance.now();
        assert.equal((await call()).status, status);
        return performance.now() - start;
      };
      const profile = await Promise.all([
        ...Array.from({ length: 12 }, () => measure(owner.list, 200)),
        ...Array.from({ length: 4 }, () => measure(() => owner.create("Tenant A", "same-key"), 201)),
        ...Array.from({ length: 2 }, () => measure(() => owner.select(memberA, 4), 200)),
      ]);
      profile.sort((a, b) => a - b);
      t.diagnostic(`Small local burst of 12 lists, 4 create replays and 2 reselections: p50 ${profile[8].toFixed(1)} ms, p95 ${profile.at(-1).toFixed(1)} ms`);
      const plans = await db.query(
        "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT t.id,m.id,t.display_name,t.status,m.status,m.kind,t.version,m.version"
        + " FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id"
        + " WHERE m.user_id=$1 AND ($2::uuid IS NULL OR m.id>$2) ORDER BY m.id LIMIT $3", [actor.userId, memberA, 26],
      );
      const plan = plans.rows[0]["QUERY PLAN"][0].Plan;
      const nodes = node => [node["Index Name"] ?? node["Node Type"], ...(node.Plans ?? []).flatMap(nodes)];
      t.diagnostic("Tiny fixture membership plan: " + nodes(plan).join(" → "));
    });

    await t.test("M022-03/06/07 suspension, availability, and revocation fail closed", async () => {
      await db.query("UPDATE tenant_memberships SET status='SUSPENDED',version=version+1 WHERE id=$1", [memberA]);
      const list = (await owner.list()).body;
      assert.equal(list.items.find(row => row.membershipId === memberA).canSwitch, false);
      assert.equal(list.activeContext, null);
      assert.equal((await owner.current(4)).status, 403);
      assert.equal((await owner.select(memberA, 4)).status, 403);
      assert.equal((await owner.create("Tenant A", "same-key")).status, 403);
      fixture.ensureUnavailable(true);
      try { assert.equal((await owner.list()).status, 503); } finally { fixture.ensureUnavailable(false); }
      fixture.ensureUnavailable("transaction");
      try { assert.equal((await owner.list()).status, 503); } finally { fixture.ensureUnavailable(false); }
      await db.query("UPDATE sessions SET revoked_at=now(),revocation_reason='LOGOUT' WHERE id=$1", [actor.sessionId]);
      assert.equal((await owner.select(memberB, 4)).status, 401);
      const audit = await db.query("SELECT count(*)::int AS n FROM workspace_access_audit WHERE event='DRAFT_CREATED'");
      assert.equal(audit.rows[0].n, 2);
      const { observations } = await apiTelemetry.snapshot();
      const workspaceSignals = observations.filter(entry => entry.operation.startsWith("workspace."));
      assert.equal(workspaceSignals.filter(entry => entry.operation === "workspace.draft_created").length, 2);
      assert.ok(workspaceSignals.some(entry => entry.operation === "workspace.select" && entry.outcome === "denied" && entry.status === 409));
      assert.ok(workspaceSignals.some(entry => entry.operation === "workspace.select" && entry.outcome === "denied" && entry.status === 403));
      assert.ok(workspaceSignals.some(entry => entry.operation === "workspace.list" && entry.outcome === "error" && entry.status === 503));
      const text = JSON.stringify(workspaceSignals);
      for (const sensitive of [actor.token, actor.csrf, actor.sessionId, actor.userId, tenantA, tenantB, "Tenant A", "Tenant B", "same-key"]) {
        assert.equal(text.includes(sensitive), false);
      }
      const traceIds = new Set(workspaceSignals.filter(entry => entry.operation === "workspace.create").map(entry => entry.traceId));
      const correlations = await db.query("SELECT correlation_id FROM workspace_access_audit WHERE event='DRAFT_CREATED'");
      for (const { correlation_id } of correlations.rows) assert.ok(traceIds.has(correlation_id.replaceAll("-", "")));
      t.diagnostic("PostgreSQL " + fixture.version + " with a disposable BullMQ queue");
    });
  });
});
