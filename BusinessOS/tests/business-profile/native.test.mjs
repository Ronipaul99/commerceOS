import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { URL } from "node:url";
import { BusinessProfileService } from "../../apps/api/dist/business-profile/service.js";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";

const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const supertest = requireApi("supertest");
const origin = "https://workspace.example.test";
const route = "settings/business-profile";
const decisionPath = id => `${route}/proposals/${id}/decision`;
const publish = { action: "PUBLISH", reason: "APPROVED" };
const keep = { mode: "KEEP" };
const full = { read: true, propose: true, submitProtected: true, review: true, reviewProtected: true, viewProtectedIndicators: true };

function requestFor(app, actor) {
  const http = supertest(app.getHttpServer());
  let context = 1;
  const send = (method, path, body, { key = randomUUID(), version, csrf = actor.csrf } = {}) => {
    const request = http[method]("/api/v1/" + path).set("Origin", origin).set("X-Forwarded-Proto", "https").set("Cookie", actor.cookie)
      .set("X-Workspace-Context-Version", String(context));
    if (version !== undefined) request.set("If-Match", '"' + version + '"');
    if (body !== undefined) request.set("X-CSRF-Token", csrf).set("Idempotency-Key", key).send(body);
    return request;
  };
  return { send, async select(membershipId) {
    context = (await send("post", "me/active-context", { membershipId }, { version: context }).expect(200)).body.contextVersion;
  } };
}

const sample = (tradeName, baselineVersion = null, requestedEffectiveAt = null) => ({
  baselineVersion, requestedEffectiveAt,
  profile: { tradeName, legalName: "Tenant A Legal", locale: "en-IN", timeZone: "Asia/Kolkata", taxPosture: "UNDECLARED",
    invoicePrefixPreference: null, paymentPreference: "UNSET", legalAddress: { countryCode: "IN", region: "Fixture district",
      city: "Fixture city", line1: "Fixture premises", line2: null, postalCode: null }, billingAddress: null },
  taxRegistration: keep, bankInstructions: keep,
});

test("M02.05 protects versioned profiles, maker-checker, history, cutover and replay using native PostgreSQL", { timeout: 175_000 }, async t => {
  const access = new Map();
  await withWorkspaceFixture({ origin, profilePolicy: async (_tx, _tenant, membership) => {
    const capabilities = access.get(membership);
    return capabilities && { capabilities, countryCodes: ["IN"] };
  } }, async ({ app, session, db, dbPort, version, ensureUnavailable }) => {
    const ownerSession = await session(), owner = requestFor(app, ownerSession);
    const make = async name => (await owner.send("post", "tenants", { displayName: name }).expect(201)).body;
    const a = await make("Tenant A"), b = await make("Tenant B");
    access.set(a.membership.id, full);
    access.set(b.membership.id, full);
    await owner.select(a.membership.id);
    async function member(capabilities) {
      const identity = await session(), mid = randomUUID(), client = requestFor(app, identity);
      await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'MEMBER',now())", [mid, a.tenant.id, identity.userId]);
      if (capabilities) access.set(mid, capabilities);
      await client.select(mid);
      return { client, mid };
    }
    const { client: reviewer, mid: reviewerId } = await member({ ...full, propose: false, submitProtected: false });
    const { client: reader } = await member({ ...full, propose: false, submitProtected: false, review: false, reviewProtected: false, viewProtectedIndicators: false });
    const { client: denied } = await member(null);
    const noStepUp = requestFor(app, await session(ownerSession.userId, false));
    await noStepUp.select(a.membership.id);
    assert.equal((await owner.send("get", route).expect(200)).body.current, null);
    await denied.send("get", route).expect(403);
    await noStepUp.send("patch", route, sample("Tenant A")).expect(403);
    await owner.send("patch", route, sample("Tenant A"), { csrf: "invalid" }).expect(403);
    await owner.send("patch", route, { ...sample("Tenant A"), tenantId: b.tenant.id }).expect(400);
    await owner.send("patch", route, { ...sample("Tenant A"), taxFeaturesEnabled: true }).expect(400);
    const invalidZone = sample("Tenant A");
    invalidZone.profile.timeZone = "Not/AZone";
    const invalidResponse = await owner.send("patch", route, invalidZone).expect(422);
    assert.equal(invalidResponse.body.code, "INVALID_PROFILE_SETTINGS");
    assert.deepEqual(invalidResponse.body.details, { field: "timeZone" });

    const first = sample("Tenant A Original");
    const tax = "SYNTHETIC-TAX-TENANT-A", account = "SYNTHETIC-BANK-TENANT-A";
    first.taxRegistration = { mode: "REPLACE", value: { registrationReference: tax } };
    first.bankInstructions = { mode: "REPLACE", value: { payeeName: "Fixture Payee", accountReference: account, routingReference: "FIXTURE-ROUTE" } };
    first.profile.taxPosture = "REVIEW_REQUESTED";
    const key = randomUUID();
    const attempts = await Promise.all(Array.from({ length: 4 }, () => owner.send("patch", route, first, { key }).expect(201)));
    const proposal = attempts[0].body;
    assert.equal(proposal.requiresDistinctReviewer, true);
    for (const response of attempts) assert.deepEqual(response.body, proposal);
    await owner.send("patch", route, { ...first, profile: { ...first.profile, tradeName: "Changed replay" } }, { key }).expect(409);
    await owner.send("post", decisionPath(proposal.id), publish, { version: 1 }).expect(403);
    await noStepUp.send("post", decisionPath(proposal.id), publish, { version: 1 }).expect(403);
    access.set(reviewerId, { ...full, reviewProtected: false });
    await reviewer.send("post", decisionPath(proposal.id), publish, { version: 1 }).expect(403);
    access.set(reviewerId, { ...full, propose: false, submitProtected: false });
    await owner.select(b.membership.id);
    await owner.send("post", decisionPath(proposal.id), publish, { version: 1 }).expect(404);
    assert.equal((await owner.send("get", route).expect(200)).body.current, null);
    await owner.select(a.membership.id);
    const decideKey = randomUUID();
    const approved = (await reviewer.send("post", decisionPath(proposal.id), publish, { version: 1, key: decideKey }).expect(200)).body;
    assert.deepEqual((await reviewer.send("post", decisionPath(proposal.id), publish, { version: 1, key: decideKey }).expect(200)).body, approved);
    assert.equal(approved.published.profile.tradeName, first.profile.tradeName);
    assert.equal(approved.published.taxFeaturesEnabled, false);
    assert.deepEqual(approved.published.protectedIndicators, { taxRegistration: "PRESENT", bankInstructions: "PRESENT" });
    const masked = (await reader.send("get", route).expect(200)).body.current;
    assert.equal(masked.protectedIndicators, null);
    await reader.send("get", route + "/proposals").expect(403);
    const rows = await db.query("SELECT tax_registration,bank_instructions FROM business_profile_versions WHERE tenant_id=$1", [a.tenant.id]);
    assert.ok(Buffer.isBuffer(rows.rows[0].bank_instructions) && rows.rows[0].bank_instructions.length > account.length);
    assert.ok(!rows.rows[0].tax_registration.includes(tax) && !rows.rows[0].bank_instructions.includes(account));

    const effectiveAt = new Date(Date.now() + 120_000).toISOString();
    const next = sample("Tenant A Later", 1, effectiveAt);
    next.profile.taxPosture = first.profile.taxPosture;
    await owner.send("patch", route, { ...next, baselineVersion: null }).expect(409);
    await owner.send("patch", route, { ...next, requestedEffectiveAt: "2020-01-01T00:00:00.000Z" }).expect(409);
    const nextProposal = (await owner.send("patch", route, next).expect(201)).body;
    const anotherProposal = (await owner.send("patch", route, { ...next, profile: { ...next.profile, tradeName: "Competing candidate" } }).expect(201)).body;
    await reviewer.send("post", decisionPath(nextProposal.id), publish, { version: 9 }).expect(409);
    await reviewer.send("post", decisionPath(nextProposal.id), publish, { version: 1 }).expect(200);
    await reviewer.send("post", decisionPath(anotherProposal.id), publish, { version: 1 }).expect(409);
    const withdrawn = (await owner.send("post", decisionPath(anotherProposal.id), { action: "WITHDRAW", reason: "WITHDRAWN_BY_MAKER" }, { version: 1 }).expect(200)).body;
    assert.equal(withdrawn.proposal.status, "WITHDRAWN");
    const current = (await owner.send("get", route).expect(200)).body;
    assert.equal(current.current.version, 1);
    assert.equal(current.latest.version, 2);

    const service = app.get(BusinessProfileService);
    const issueAt = new Date(effectiveAt);
    const priorAt = new Date(+issueAt - 1);
    const snapshots = await dbPort.transaction(async tx => ({
      before: await service.documentSnapshot(tx, a.tenant.id, priorAt), after: await service.documentSnapshot(tx, a.tenant.id, issueAt),
      pinned: await service.documentSnapshot(tx, a.tenant.id, issueAt, 1), other: await service.documentSnapshot(tx, b.tenant.id, issueAt),
    }));
    assert.equal(snapshots.before.profile.tradeName, first.profile.tradeName);
    assert.equal(snapshots.after.profile.tradeName, next.profile.tradeName);
    assert.deepEqual(snapshots.before, snapshots.pinned);
    assert.equal(snapshots.other, null);
    await assert.rejects(db.query("UPDATE business_profile_versions SET profile='{}' WHERE tenant_id=$1 AND version=1", [a.tenant.id]), { code: "55000" });
    const history = (await owner.send("get", route + "/history?limit=1").expect(200)).body;
    assert.equal(history.items[0].version.version, 2);
    assert.ok(history.items[0].changes.some(change => change.field === "tradeName" && change.before === first.profile.tradeName && change.after === next.profile.tradeName));
    await reader.send("get", route + "/history?cursor=" + history.nextCursor).expect(400);
    const prior = (await owner.send("get", route + "/history?cursor=" + history.nextCursor).expect(200)).body;
    assert.equal(prior.items[0].version.version, 1);
    assert.equal(prior.items[0].protectedChanges.length, 2);
    assert.ok(!JSON.stringify([attempts[0].body, approved, history, prior, snapshots]).includes(account));
    assert.ok(!JSON.stringify([attempts[0].body, approved, history, prior, snapshots]).includes(tax));
    assert.equal((await db.query("SELECT count(*)::int AS n FROM business_profile_audit WHERE action='PUBLISHED'")).rows[0].n, 2);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM business_profile_audit WHERE action='SUBMITTED'")).rows[0].n, 3);
    ensureUnavailable(true);
    try { await owner.send("get", route).expect(503); }
    finally { ensureUnavailable(false); }
    const start = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => owner.send("get", route).expect(200)));
    const elapsed = performance.now() - start;
    const { rows: [plan] } = await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) SELECT version FROM business_profile_versions
      WHERE tenant_id=$1 AND effective_at<=$2 ORDER BY effective_at DESC LIMIT 1`, [a.tenant.id, issueAt]);
    assert.equal(plan["QUERY PLAN"][0].Plan["Actual Rows"], 1);
    t.diagnostic(`PostgreSQL ${version}, 8 permission-gated profile reads: ${elapsed.toFixed(1)} ms. Cutover query: ${plan["QUERY PLAN"][0]["Execution Time"]} ms.`);
  });
});
