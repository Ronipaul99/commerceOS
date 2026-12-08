import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { MerchantReports } from "../../apps/api/dist/merchant-export/reports.js";
import { MerchantPrivacy } from "../../apps/api/dist/merchant-export/privacy.js";
import { seal } from "../../apps/api/dist/owner-auth/crypto.js";
import { branch, tenant } from "../audit-history/fixtures.mjs";
import { client, withCommitWorker } from "../import-commit/fixtures.mjs";
import { until } from "../imports/fixtures.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { merchantFixture, postFixture, withMerchantWorker } from "./fixtures.mjs";

const origin = "https://workspace.example.test";
const base = "exports";
const input = (dataset = "CATALOG", format = "JSON") => ({ dataset, format });
const get = (actor, job) => actor.send("get", base + "/" + job.id);
const issue = (actor, job, options = {}) => actor.send("post", base + "/" + job.id + "/download-grants", { match: job.version, body: {}, ...options });
const retrieve = (actor, job, proof, csrf) => actor.send("post", base + "/" + job.id + "/download", { body: {}, csrf }).set("X-Export-Grant", proof);
const ready = (actor, job) => until(() => get(actor, job), ["READY", "FAILED", "CANCELLED"]);
const start = async (actor, body, key) => (await actor.send("post", base, { body, key }).expect(202)).body;

test("M0211-01–04: native portability, private grants, hold authority and worker recovery", { timeout: 250_000 }, async t => {
  const fixture = merchantFixture();
  await withWorkspaceFixture({ origin, ...fixture.options }, async context => {
    const { db, app, session } = context;
    const a = await tenant(context, fixture, "Tenant A", origin), b = await tenant(context, fixture, "Tenant B", origin);
    const a1 = await branch(context, a, "A1"), b1 = await branch(context, b, "B1");
    const secretContact = "only-a@example.test";
    fixture.fixture.authorities.get(a.tenant).branchLocations.set(a1.id, new Set([a1.primaryLocationId]));
    await withCommitWorker(app, async (_service, startWorker) => {
      const stop = await startWorker();
      try {
        const result = await postFixture(a.send, ["A-001,Fixture customer," + secretContact + ",+12025550114"],
          ["reference", "name", "email", "phone"], "CUSTOMERS");
        assert.equal(result.status, "COMMITTED", result.errorCode);
        const other = await postFixture(b.send, ["B-001,Tenant B customer"], ["reference", "name"], "CUSTOMERS");
        assert.equal(other.status, "COMMITTED", other.errorCode);
        const catalog = await postFixture(a.send, ["A-ITEM,Fixture item,EA"], ["sku", "name", "unit"], "PRODUCTS");
        assert.equal(catalog.status, "COMMITTED", catalog.errorCode);
        await a.sku("A-STOCK", 2);
        const movement = await postFixture(a.send, ["A-STOCK," + a1.primaryLocationId + ",1.25,2000-01-01T00:00:00Z"],
          ["sku", "locationRef", "quantity", "effectiveAt"], "OPENING_STOCK", a1.id);
        assert.equal(movement.status, "COMMITTED", movement.errorCode);
        await a.send("post", "import-commits/" + movement.commitId + "/reverse", {
          match: movement.version, body: { reasonCode: "IMPORT_ERROR", acknowledged: true },
        }).expect(200);
      } finally { await stop(); }
    });

    const aCustomer = (await db.query("SELECT id,details,source_commit_id,source_row FROM fixture_import_entities WHERE tenant_id=$1"
      + " AND namespace='CUSTOMERS'", [a.tenant])).rows[0];
    const bCustomer = (await db.query("SELECT id FROM fixture_import_entities WHERE tenant_id=$1 AND namespace='CUSTOMERS'", [b.tenant])).rows[0];
    await a.send("post", base, { body: input("CUSTOMERS") }).expect(403);
    fixture.notices.add(a.tenant);
    fixture.notices.add(b.tenant);
    await a.send("post", base, { body: { ...input(), tenantId: b.tenant } }).expect(400);
    await a.send("post", base, { body: { ...input(), branchId: a1.id } }).expect(400);
    await a.send("post", base, { body: { ...input("OPENING_STOCK"), branchId: b1.id } }).expect(404);
    const otherOwner = await session(a.actor.userId);
    await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
      + " VALUES($1,$2,$3,$4,2)", [otherOwner.sessionId, otherOwner.userId, a.tenant, a.membership]);
    const alternate = { send: client(app, otherOwner, origin) };
    const staff = await session();
    await seedBrowserMember(context, a.tenant, staff, "MEMBER");
    await client(app, staff, origin)("get", base).expect(403);
    const basic = await session(a.actor.userId, false);
    await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
      + " VALUES($1,$2,$3,$4,2)", [basic.sessionId, basic.userId, a.tenant, a.membership]);
    await client(app, basic, origin)("get", base).expect(403);

    const service = app.get(MerchantReports);
    const key = randomUUID();
    const jobs = await Promise.all(Array.from({ length: 3 }, () => start(a, input("CUSTOMERS"), key)));
    const queued = jobs[0];
    assert.ok(jobs.every(job => job.id === queued.id && job.status === "QUEUED"));
    await a.send("post", base, { body: input(), key }).expect(409);
    await a.send("post", base, { body: input() }).expect(429);
    await get(b, queued).expect(404);
    const interrupted = (await service.claim(1))[0];
    assert.equal(interrupted.job, queued.id);
    await db.query("UPDATE report_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE tenant_id=$1 AND id=$2", [a.tenant, queued.id]);
    const otherJob = await start(b, input("CUSTOMERS"));
    const startedAt = performance.now();
    await withMerchantWorker(app, async () => {
      const [current, other] = await Promise.all([ready(a, queued), ready(b, otherJob)]);
      assert.equal(current.status, "READY", current.errorCode);
      assert.equal(other.status, "READY", other.errorCode);
      assert.equal(current.rowCount, 1);
      await service.process(interrupted);
      const cipher = (await db.query("SELECT payload,generation FROM report_jobs WHERE id=$1", [current.id])).rows[0];
      assert.ok(Buffer.isBuffer(cipher.payload) && !cipher.payload.includes(Buffer.from("Fixture customer")));
      assert.ok(cipher.generation > interrupted.generation);
      const replayKey = randomUUID();
      const one = (await issue(a, current, { key: replayKey }).expect(201)).body;
      assert.deepEqual((await issue(a, current, { key: replayKey }).expect(201)).body, one);
      const two = (await issue(a, current).expect(201)).body;
      await issue(a, current, { key: replayKey }).expect(404);
      await retrieve(a, current, one.proof).expect(404);
      await retrieve(b, current, two.proof).expect(404);
      await retrieve(alternate, current, two.proof).expect(404);
      await retrieve(a, current, two.proof, "bad").expect(403);
      fixture.notices.delete(a.tenant);
      await retrieve(a, current, two.proof).expect(404);
      fixture.notices.add(a.tenant);
      const responses = await Promise.all([retrieve(a, current, two.proof), retrieve(a, current, two.proof)]);
      assert.deepEqual(responses.map(response => response.status).sort(), [200, 404]);
      const downloaded = responses.find(response => response.status === 200);
      assert.equal(downloaded.headers["x-export-schema-version"], "1");
      assert.match(downloaded.headers["cache-control"], /no-store/);
      assert.deepEqual(downloaded.body.rows, [{ id: aCustomer.id, displayName: "Fixture customer",
        importReceiptId: aCustomer.source_commit_id, importRow: aCustomer.source_row }]);
      assert.ok(!downloaded.text.includes(secretContact) && !downloaded.text.includes("Tenant B customer"));
      t.diagnostic("Recovered export plus concurrent Tenant B export and scoped download in " + (performance.now() - startedAt).toFixed(1) + " ms.");

      const expiring = (await issue(a, current).expect(201)).body;
      await db.query("UPDATE report_download_grants SET issued_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute'"
        + " WHERE job_id=$1 AND generation=3", [current.id]);
      await retrieve(a, current, expiring.proof).expect(404);
      await db.query("UPDATE report_jobs SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [current.id]);
      await service.expire();
      assert.equal((await get(a, current).expect(200)).body.status, "EXPIRED");
      assert.deepEqual((await db.query("SELECT payload,key_version FROM report_jobs WHERE id=$1", [current.id])).rows[0], { payload: null, key_version: null });

      const stock = await ready(a, await start(a, { ...input("OPENING_STOCK"), branchId: a1.id }));
      assert.equal(stock.status, "READY", stock.errorCode);
      const stockProof = (await issue(a, stock).expect(201)).body.proof;
      const stockFile = (await retrieve(a, stock, stockProof).expect(200)).body;
      const opening = stockFile.rows.find(row => row.kind === "OPENING"), reversal = stockFile.rows.find(row => row.kind === "REVERSAL");
      assert.equal(opening.quantity, "1.25000000");
      assert.equal(reversal.quantity, "-1.25000000");
      assert.equal(reversal.reversesId, opening.id);
      assert.ok(stockFile.rows.every(row => row.branchId === a1.id && row.unit === "EA"));
      const catalog = await ready(a, await start(a, input()));
      const catalogProof = (await issue(a, catalog).expect(201)).body.proof;
      await db.query("UPDATE tenants SET status='SUSPENDED' WHERE id=$1", [a.tenant]);
      try { await retrieve(a, catalog, catalogProof).expect(403); }
      finally { await db.query("UPDATE tenants SET status='DRAFT' WHERE id=$1", [a.tenant]); }
      const catalogFile = (await retrieve(a, catalog, catalogProof).expect(200)).body;
      assert.equal(catalogFile.rows.length, 1);
      assert.equal(catalogFile.rows[0].sku, "A-ITEM");
      assert.ok(catalogFile.rows[0].importReceiptId);

      const tricky = seal(context.identity.keys.sealing, "fixture-import-entity:" + a.tenant + ":" + aCustomer.id,
        { name: "=1+1", email: secretContact, phone: "+12025550114" });
      await db.query("UPDATE fixture_import_entities SET details=$2 WHERE id=$1", [aCustomer.id, tricky]);
      const csv = await ready(a, await start(a, input("CUSTOMERS", "CSV")));
      const csvGrant = (await issue(a, csv).expect(201)).body.proof;
      const csvFile = await retrieve(a, csv, csvGrant).expect(200);
      assert.match(csvFile.text, /'=1\+1/);
      assert.ok(!csvFile.text.includes(secretContact));
      const empty = await ready(b, await start(b, input("CATALOG", "CSV")));
      assert.equal(empty.rowCount, 0);
      const emptyProof = (await issue(b, empty).expect(201)).body.proof;
      const emptyFile = await retrieve(b, empty, emptyProof).expect(200);
      assert.match(emptyFile.text, /^"schemaVersion","snapshotAt","id","sku",/);
      assert.equal(emptyFile.text.trimEnd().split(/\r?\n/).length, 1);
    });

    const cursor = (await a.send("get", base + "?limit=1").expect(200)).body.nextCursor;
    assert.ok(cursor);
    await b.send("get", base + "?cursor=" + cursor).expect(400);
    await a.send("get", base + "?cursor=" + cursor).expect(200);
    const running = await start(a, input("CUSTOMERS"));
    const lease = (await service.claim(1))[0];
    await a.send("post", base + "/" + running.id + "/cancel", { match: running.version, body: {} }).expect(409);
    const current = (await get(a, running).expect(200)).body;
    await a.send("post", base + "/" + running.id + "/cancel", { match: current.version, body: {} }).expect(200);
    await service.process(lease);
    assert.equal((await get(a, running).expect(200)).body.status, "CANCELLED");
    const denied = await start(a, input("CUSTOMERS"));
    const accessClaim = (await service.claim(1))[0];
    fixture.notices.delete(a.tenant);
    await service.process(accessClaim);
    assert.equal((await get(a, denied).expect(200)).body.errorCode, "EXPORT_ACCESS_CHANGED");
    fixture.notices.add(a.tenant);

    const route = "privacy-requests", create = (actor, body, key) => actor.send("post", route, { body, key });
    await create(a, { type: "ERASURE", customerId: bCustomer.id }).expect(404);
    await create(a, { type: "ERASURE", customerId: aCustomer.id, approve: true }).expect(400);
    const caseKey = randomUUID();
    const privacyCase = (await create(a, { type: "ERASURE", customerId: aCustomer.id }, caseKey).expect(201)).body;
    assert.equal((await create(a, { type: "ERASURE", customerId: aCustomer.id }, caseKey).expect(201)).body.id, privacyCase.id);
    const policy = app.get(MerchantPrivacy), operator = randomUUID(), assessment = (version, close) =>
      policy.assess(operator, a.tenant, privacyCase.id, '"' + version + '"', randomUUID(), close);
    await assert.rejects(assessment(1), { status: 404 });
    const expiry = new Date(Date.now() + 60_000);
    const review = { tenant: a.tenant, customerId: aCustomer.id, expiresAt: expiry, subjectVerified: false, holdActive: true, policyRevision: 1 };
    fixture.reviews.set([operator, a.tenant, privacyCase.id].join(":"), review);
    review.expiresAt = new Date(0);
    await assert.rejects(assessment(1), { status: 404 });
    review.expiresAt = expiry;
    const unverified = await assessment(1);
    assert.equal(unverified.status, "AWAITING_VERIFICATION");
    review.subjectVerified = true;
    const held = await assessment(unverified.version);
    assert.equal(held.status, "RETENTION_HOLD");
    await assert.rejects(assessment(held.version, true), { status: 409 });
    await b.send("post", route + "/" + held.id + "/withdraw", { body: {}, match: held.version }).expect(404);
    const closure = (await create(a, { type: "WORKSPACE_CLOSURE" }).expect(201)).body;
    fixture.reviews.set([operator, a.tenant, closure.id].join(":"), { ...review, customerId: null });
    assert.equal((await policy.assess(operator, a.tenant, closure.id, '"1"', randomUUID())).status, "RETENTION_HOLD");
    review.holdActive = false;
    review.policyRevision++;
    const released = await assessment(held.version);
    assert.equal(released.status, "AWAITING_POLICY");
    const closed = await assessment(released.version, true);
    assert.equal(closed.status, "CLOSED_NO_ACTION");
    await a.send("post", route + "/" + held.id + "/withdraw", { body: {}, match: held.version }).expect(409);
    assert.equal((await db.query("SELECT status FROM tenants WHERE id=$1", [a.tenant])).rows[0].status, "DRAFT");
    const balance = (await db.query("SELECT count(*)::int AS count,sum(quantity)::text AS quantity"
      + " FROM fixture_opening_movements WHERE tenant_id=$1", [a.tenant])).rows[0];
    assert.deepEqual(balance, { count: 2, quantity: "0.00000000" });
    assert.equal((await db.query("SELECT count(*)::int AS total FROM fixture_import_entities WHERE id=$1", [aCustomer.id])).rows[0].total, 1);
    const audit = (await db.query("SELECT action,reason_code,changes FROM audit_logs WHERE tenant_id=$1"
      + " AND source_domain IN ('REPORT','PRIVACY')", [a.tenant])).rows;
    assert.ok(audit.some(row => row.action === "PRIVACY_REQUEST_ASSESSED"));
    const text = JSON.stringify(audit);
    assert.ok(!text.includes(secretContact) && !text.includes("Fixture customer"));
    const plan = (await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM report_jobs WHERE tenant_id=$1 AND requester_membership_id=$2"
      + " ORDER BY created_at DESC,id DESC LIMIT 25", [a.tenant, a.membership])).rows[0]["QUERY PLAN"][0];
    t.diagnostic("Scoped report list query " + plan["Execution Time"] + " ms.");
  });
});
