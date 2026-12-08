import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { URL } from "node:url";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { evidenceFixture, profile, verifyContact } from "./fixtures.mjs";

const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const supertest = requireApi("supertest");
const origin = "https://workspace.example.test";
const path = "onboarding";
const profileRoute = "settings/business-profile";
const full = { read: true, propose: true, submitProtected: false, review: true, reviewProtected: false, viewProtectedIndicators: false };

function client(app, actor) {
  const http = supertest(app.getHttpServer());
  let contextVersion = 1;
  function send(method, route, body, { key = randomUUID(), version, csrf = actor.csrf, from = origin, context = contextVersion } = {}) {
    const request = http[method]("/api/v1/" + route).set("Origin", from).set("X-Forwarded-Proto", "https")
      .set("Cookie", actor.cookie).set("X-Workspace-Context-Version", String(context));
    if (version !== undefined) request.set("If-Match", '"' + version + '"');
    if (body !== undefined) request.set("X-CSRF-Token", csrf).set("Idempotency-Key", key).send(body);
    return request;
  }
  return {
    send,
    read: () => send("get", path),
    save: (step, draft, version, extra) => send("patch", path + "/steps/" + step, { action: "SAVE", draft }, { version, ...extra }),
    skip: (step, task, version) => send("patch", path + "/steps/" + step, { action: "SKIP_OPTIONAL", task }, { version }),
    validate: version => send("post", path + "/validate", {}, { version }),
    activate: (evidenceVersion, version, key) => send("post", path + "/activate", { evidenceVersion, acknowledgment: true }, { version, key }),
    async select(membershipId) {
      contextVersion = (await send("post", "me/active-context", { membershipId }, { version: contextVersion }).expect(200)).body.contextVersion;
      return contextVersion;
    },
  };
}

test("M026-01 through M026-05: resumable Owner setup and fail-closed activation on native PostgreSQL", { timeout: 175_000 }, async t => {
  const { tenants, grants, options } = evidenceFixture();
  await withWorkspaceFixture({ origin, ...options }, async fixture => {
    const { app, db, session, ensureUnavailable } = fixture;
    const actor = await session(), owner = client(app, actor);
    await verifyContact(fixture, actor, "tenant-a-owner@example.test");
    const a = (await owner.send("post", "tenants", { displayName: "Tenant A" }).expect(201)).body;
    const b = (await owner.send("post", "tenants", { displayName: "Tenant B" }).expect(201)).body;
    const sku = randomUUID(), rejectedImport = randomUUID();
    tenants.set(a.tenant.id, { sku, revision: 1 });
    grants.set(a.membership.id, full);
    const formerContext = await owner.select(b.membership.id);
    await owner.read().expect(403);
    tenants.set(b.tenant.id, { sku: randomUUID(), revision: 1 });
    const branch = (await owner.send("post", "settings/branches", { code: "B", name: "Tenant B Branch",
      initialLocation: { code: "B1", name: "Tenant B stock", kind: "IN_STORE" } }).expect(201)).body;
    await owner.select(a.membership.id);
    const first = await owner.read().expect(200);
    assert.equal(first.headers.etag, '"0"');
    assert.equal(first.headers["cache-control"], "private, no-store");
    assert.equal(first.body.status, "NOT_STARTED");
    assert.equal(first.body.steps.length, 10);
    assert.equal(first.body.ownerContact, "t***@example.test");
    await supertest(app.getHttpServer()).get("/api/v1/onboarding").set("X-Forwarded-Proto", "https").expect(401);
    await owner.send("get", path, undefined, { context: formerContext }).expect(409);
    await owner.save("OWNER_BUSINESS", { tenantId: b.tenant.id }, 0).expect(400);
    await owner.save("OWNER_BUSINESS", { businessType: "SERVICES" }, 0).expect(400);
    await owner.save("OWNER_BUSINESS", { tradeName: "Tenant A" }, 0, { csrf: "missing" }).expect(403);
    await owner.save("OWNER_BUSINESS", { tradeName: "Tenant A" }, 0, { from: "https://untrusted.example.test" }).expect(403);
    await owner.save("BRANCH_LOCATIONS", { branchId: branch.id }, 0).expect(400);
    await owner.save("BRANCH_LOCATIONS", { branchReference: branch.id }, 0).expect(403);
    await owner.save("FULFILMENT_RETURNS", { dispatchLocationId: branch.primaryLocationId }, 0).expect(403);
    await owner.activate("0".repeat(64), 0).expect(409);
    await owner.skip("DATA_IMPORT", "CATALOG_IMPORT", 0).expect(409);
    await owner.skip("LEGAL_ADDRESS", "CATALOG_IMPORT", 0).expect(400);

    const staff = await session();
    const staffMembership = randomUUID(), staffClient = client(app, staff);
    await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'MEMBER',now())",
      [staffMembership, a.tenant.id, staff.userId]);
    grants.set(staffMembership, full);
    await staffClient.select(staffMembership);
    await staffClient.read().expect(403);
    await staffClient.save("OWNER_BUSINESS", { tradeName: "Changed" }, 0).expect(403);
    const proposal = (await owner.send("patch", profileRoute, profile("Tenant A")).expect(201)).body;
    await staffClient.send("post", profileRoute + "/proposals/" + proposal.id + "/decision",
      { action: "PUBLISH", reason: "APPROVED" }, { version: proposal.revision }).expect(200);
    const location = (await owner.send("post", "settings/branches", { code: "A", name: "Tenant A Branch",
      initialLocation: { code: "A1", name: "Tenant A stock", kind: "IN_STORE" } }).expect(201)).body;

    const forms = {
      OWNER_BUSINESS: { tradeName: "Tenant A Trading", businessType: "STOCK_TRACKED_TRADE" },
      LEGAL_ADDRESS: { profileVersion: 1 },
      BRANCH_LOCATIONS: { branchReference: location.id, primaryStockLocationId: location.primaryLocationId, fulfilmentOriginId: location.fulfillmentOriginId },
      CATALOG_POLICIES: { catalogPolicyVersion: 1 },
      DATA_IMPORT: { committedImportId: rejectedImport },
      PRICE_TAX_INVOICE: { pricingPolicyVersion: 1, profileVersion: 1, invoicePolicyVersion: 1 },
      PAYMENT_COLLECTIONS: { collectionPolicyVersion: 1 },
      FULFILMENT_RETURNS: { fulfilmentMode: "PICKUP", dispatchLocationId: location.fulfillmentOriginId, returnsPolicyVersion: 1 },
      TEAM_CHANNELS: { manualSales: true },
      GO_LIVE_CHECK: { reviewNote: "Synthetic readiness review" },
    };
    const savedKey = randomUUID();
    const duplicates = await Promise.all(Array.from({ length: 2 }, () =>
      owner.save("OWNER_BUSINESS", forms.OWNER_BUSINESS, 0, { key: savedKey }).expect(200)));
    assert.deepEqual(duplicates[0].body, duplicates[1].body);
    await owner.save("OWNER_BUSINESS", { tradeName: "Changed replay" }, 0, { key: savedKey }).expect(409);
    let progress = duplicates[0].body;
    for (const [step, draft] of Object.entries(forms).slice(1)) {
      progress = (await owner.save(step, draft, progress.revision).expect(200)).body;
    }
    assert.ok(progress.steps.every(step => step.revision === 1));
    const incomplete = (await owner.validate(progress.revision).expect(200)).body;
    assert.equal(incomplete.status, "IN_PROGRESS");
    assert.equal(incomplete.checks.find(check => check.step === "DATA_IMPORT").state, "REJECTED");
    assert.equal(incomplete.evidenceVersion, null);
    assert.equal((await owner.send("post", "auth/logout", {}).expect(204)).status, 204);
    await owner.read().expect(401);
    const resumed = client(app, await session(actor.userId));
    await resumed.select(a.membership.id);
    progress = (await resumed.read().expect(200)).body;
    assert.deepEqual(progress.steps.find(step => step.key === "OWNER_BUSINESS").draft, forms.OWNER_BUSINESS);
    assert.equal(progress.revision, incomplete.revision);
    const [competing, winning] = await Promise.all([
      resumed.save("DATA_IMPORT", { firstSkuId: sku }, progress.revision), resumed.save("DATA_IMPORT", { firstSkuId: sku }, progress.revision),
    ]);
    assert.deepEqual([competing.status, winning.status].sort(), [200, 409]);
    progress = (competing.status === 200 ? competing : winning).body;
    progress = (await resumed.skip("DATA_IMPORT", "CATALOG_IMPORT", progress.revision).expect(200)).body;
    progress = (await resumed.skip("TEAM_CHANNELS", "SOCIAL_CHANNEL", progress.revision).expect(200)).body;
    assert.equal(progress.checks.find(check => check.code === "CATALOG_IMPORT").state, "SKIPPED");
    assert.equal(progress.checks.find(check => check.step === "DATA_IMPORT" && check.required).state, "PASS");

    for (const failure of ["PAYMENT_COLLECTIONS", "PRICE_TAX_INVOICE", "GO_LIVE_CHECK"]) {
      tenants.get(a.tenant.id).unavailable = failure;
      progress = (await resumed.validate(progress.revision).expect(200)).body;
      assert.equal(progress.status, "IN_PROGRESS");
      assert.equal(progress.checks.find(check => check.step === failure && check.required).state, "UNAVAILABLE");
    }
    delete tenants.get(a.tenant.id).unavailable;
    const oldCheck = (await resumed.validate(progress.revision).expect(200)).body;
    assert.equal(oldCheck.status, "READY_FOR_REVIEW");
    assert.ok(oldCheck.evidenceVersion);
    const nonElevated = client(app, await session(actor.userId, false));
    await nonElevated.select(a.membership.id);
    await nonElevated.activate(oldCheck.evidenceVersion, oldCheck.revision).expect(403);
    tenants.get(a.tenant.id).revision++;
    const changed = await resumed.activate(oldCheck.evidenceVersion, oldCheck.revision).expect(409);
    assert.equal(changed.body.code, "ONBOARDING_EVIDENCE_CHANGED");
    const invalidated = (await resumed.read().expect(200)).body;
    assert.equal(invalidated.status, "IN_PROGRESS");
    assert.equal(invalidated.evidenceVersion, null);
    const check = (await resumed.validate(invalidated.revision).expect(200)).body;
    const other = client(app, await session(actor.userId));
    await other.select(a.membership.id);
    const activationKey = randomUUID();
    const concurrent = await Promise.all([resumed.activate(check.evidenceVersion, check.revision, activationKey),
      other.activate(check.evidenceVersion, check.revision, activationKey)]);
    assert.ok(concurrent.some(result => result.status === 200));
    assert.ok(concurrent.every(result => [200, 409].includes(result.status)));
    const active = (await resumed.activate(check.evidenceVersion, check.revision, activationKey).expect(200)).body;
    assert.equal(active.status, "ACTIVE");
    assert.equal(active.revision, check.revision + 1);
    await resumed.activate(check.evidenceVersion, check.revision).expect(409);
    await resumed.save("OWNER_BUSINESS", forms.OWNER_BUSINESS, active.revision).expect(409);
    await nonElevated.activate(check.evidenceVersion, check.revision, activationKey).expect(403);
    const audit = (await db.query("SELECT * FROM onboarding_activation_audit")).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].evidence_version, check.evidenceVersion);
    assert.equal(audit[0].actor_membership_id, a.membership.id);
    await assert.rejects(db.query("DELETE FROM onboarding_activation_audit"), { code: "55000" });
    await assert.rejects(db.query("UPDATE onboarding_steps SET draft='{}' WHERE tenant_id=$1", [a.tenant.id]), { code: "55000" });
    assert.deepEqual((await db.query("SELECT display_name,status,version::int FROM tenants ORDER BY display_name")).rows,
      [{ display_name: "Tenant A", status: "ACTIVE", version: 2 }, { display_name: "Tenant B", status: "DRAFT", version: 1 }]);
    await resumed.select(b.membership.id);
    const isolated = (await resumed.read().expect(200)).body;
    assert.equal(isolated.status, "NOT_STARTED");
    assert.ok(!JSON.stringify(isolated).includes("Tenant A Trading"));
    await resumed.select(a.membership.id);
    ensureUnavailable(true);
    try { await resumed.read().expect(503); } finally { ensureUnavailable(false); }
    const start = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => resumed.read().expect(200)));
    const { rows: [plan] } = await db.query("EXPLAIN (ANALYZE, FORMAT JSON) SELECT * FROM onboarding_steps WHERE tenant_id=$1", [a.tenant.id]);
    assert.equal(plan["QUERY PLAN"][0].Plan["Actual Rows"], 10);
    t.diagnostic(`PostgreSQL ${fixture.version}; 8 authenticated reads and query measurement: ${(performance.now() - start).toFixed(1)} ms. Step lookup execution: ${plan["QUERY PLAN"][0]["Execution Time"]} ms.`);
  });
});
