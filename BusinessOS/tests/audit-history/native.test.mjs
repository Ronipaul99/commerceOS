import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { AuditCapture } from "../../apps/api/dist/audit-history/capture.js";
import { AuditHistoryService } from "../../apps/api/dist/audit-history/service.js";
import { pool } from "../../packages/database/fixtures/cluster.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { client, createPreview, review, withCommitWorker } from "../import-commit/fixtures.mjs";
import { until } from "../imports/fixtures.mjs";
import { auditFixture, branch, currentRange, listPath, tenant, update } from "./fixtures.mjs";

const origin = "https://workspace.example.test";
const samplePii = "private@example.test";

test("M0210-01–05: branch and stock evidence, immutability, replay, scope, protected export and measured lookup",
  { timeout: 235_000 }, async t => {
    const fixture = auditFixture();
    await withWorkspaceFixture({ origin, ...fixture.options,
      rolePolicy: async () => ({ administerRoles: true, manageBranches: true, useOperationalPermissions: true, approvalUnitCodes: ["EA"] }),
      employeePolicy: { entitled: id => fixture.tenants.has(id) },
      profilePolicy: async () => ({ countryCodes: ["IN"], capabilities: {
        read: true, propose: true, review: true, submitProtected: true, reviewProtected: true, viewProtectedIndicators: true,
      } }),
    }, async context => {
      const { app, db, dbPort, identity, session, localDatabase } = context;
      const a = await tenant(context, fixture, "Tenant A", origin), b = await tenant(context, fixture, "Tenant B", origin);
      const a1 = await branch(context, a, "A1"), a2 = await branch(context, a, "A2"), b1 = await branch(context, b, "B1");
      const filters = currentRange(), settings = { ...filters, category: "SETTINGS", branchId: a1.id };
      const requestId = randomUUID(), changeKey = randomUUID();
      const updated = (await update(a, a1, samplePii, { requestId, key: changeKey }).expect(200)).body;
      await update(a, a1, samplePii, { requestId, key: changeKey }).expect(200);
      const { body: settingsPage } = await a.send("get", listPath(settings)).expect(200);
      assert.equal(settingsPage.items.filter(row => row.action === "BRANCH_UPDATED").length, 1);
      const change = settingsPage.items.find(row => row.action === "BRANCH_UPDATED");
      assert.equal(change.requestId, requestId);
      assert.equal(change.actor.reference, a.membership);
      assert.equal(change.resource.id, a1.id);
      assert.ok(Number.isFinite(Date.parse(change.occurredAt)));
      const { body: event } = await a.send("get", "audit-logs/" + change.id).expect(200);
      assert.deepEqual(event.changes, [{ field: "labelChanged", before: false, after: true }, { field: "version", before: 1, after: 2 }]);
      assert.equal(event.reasonCode, "UPDATED");
      assert.ok(!JSON.stringify(event).includes(samplePii));

      await b.send("get", "audit-logs/" + change.id).expect(404);
      await a.send("get", listPath({ ...filters, branchId: b1.id })).expect(404);
      const page = (await a.send("get", listPath({ ...filters, limit: 1 })).expect(200)).body;
      assert.ok(page.nextCursor);
      await b.send("get", listPath({ ...filters, limit: 1, cursor: page.nextCursor })).expect(400);
      await a.send("get", listPath({ ...filters, limit: 1, cursor: page.nextCursor, branchId: a2.id })).expect(400);
      const next = (await a.send("get", listPath({ ...filters, limit: 1, cursor: page.nextCursor })).expect(200)).body;
      assert.notEqual(page.items[0].id, next.items[0].id);
      const staff = await session();
      const staffMember = await seedBrowserMember(context, a.tenant, staff, "MEMBER");
      await client(app, staff, origin)("get", listPath(filters)).expect(403);
      const { body: grantRecord } = await a.send("post", "role-assignments", { match: 1, body: {
        membershipId: staffMember, branchId: a1.id, roleCode: "CASHIER_SALES", roleRevision: 1,
        maxApprovalQuantity: null, approvalUnitCode: null,
      } }).expect(201);
      await a.send("post", "role-assignments/" + grantRecord.id + "/revoke", { match: 1, body: { reasonCode: "ACCESS_REMOVED" } }).expect(200);
      const { body: staffRecord } = await a.send("post", "employees", { body: { displayName: "Synthetic staff record" } }).expect(201);
      const { body: accessEvents } = await a.send("get", listPath({ ...filters, category: "ACCESS" })).expect(200);
      assert.equal(accessEvents.items.find(row => row.action === "ROLE_GRANTED").relatedDocument.id, staffMember);
      const revoked = accessEvents.items.find(row => row.action === "ROLE_REVOKED");
      assert.equal(revoked.reasonCode, "ACCESS_REMOVED");
      assert.equal(revoked.resource.id, grantRecord.id);
      assert.equal(accessEvents.items.find(row => row.action === "EMPLOYEE_CREATED").resource.id, staffRecord.id);
      const profilePath = "settings/business-profile", bankReference = "SYNTHETIC-BANK-FOR-REDACTION";
      const { body: proposal } = await a.send("patch", profilePath, { body: { baselineVersion: null, requestedEffectiveAt: null,
        profile: { tradeName: "Tenant A", legalName: "Tenant A Legal", locale: "en-IN", timeZone: "Asia/Kolkata", taxPosture: "UNDECLARED",
          invoicePrefixPreference: null, paymentPreference: "UNSET", legalAddress: { countryCode: "IN", region: "Fixture region",
            city: "Fixture city", line1: "Fixture premises", line2: null, postalCode: null }, billingAddress: null },
        taxRegistration: { mode: "KEEP" }, bankInstructions: { mode: "REPLACE", value: { payeeName: "Fixture Payee",
          accountReference: bankReference, routingReference: "FIXTURE-ROUTE" } },
      } }).expect(201);
      await a.send("post", profilePath + "/proposals/" + proposal.id + "/decision",
        { match: 1, body: { action: "WITHDRAW", reason: "WITHDRAWN_BY_MAKER" } }).expect(200);
      const profiled = (await db.query("SELECT action,changes FROM audit_logs WHERE tenant_id=$1 AND resource_id=$2 ORDER BY occurred_at",
        [a.tenant, proposal.id])).rows;
      assert.deepEqual(profiled.map(row => row.action), ["PROFILE_SUBMITTED", "PROFILE_WITHDRAWN"]);
      assert.ok(!JSON.stringify(profiled).includes(bankReference));
      const basic = await session(a.actor.userId, false);
      await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
        + " VALUES($1,$2,$3,$4,2)", [basic.sessionId, basic.userId, a.tenant, a.membership]);
      await client(app, basic, origin)("get", listPath(filters)).expect(403);

      const audit = app.get(AuditHistoryService);
      const operator = randomUUID(), supportCase = randomUUID(), grantKey = operator + ":" + supportCase;
      const supportFilters = { ...filters, category: null, action: null, branchId: null };
      await assert.rejects(audit.listForSupport(operator, supportCase, supportFilters, randomUUID()), { status: 404 });
      fixture.grants.set(grantKey, { tenantId: a.tenant, branchId: a1.id, expiresAt: new Date(Date.now() + 10000), categories: ["SETTINGS"] });
      const permitted = await audit.listForSupport(operator, supportCase, supportFilters, randomUUID());
      assert.deepEqual(new Set(permitted.map(row => row.branchId)), new Set([a1.id]));
      assert.ok(permitted.every(row => !("actor" in row) && !("requestId" in row)));
      await assert.rejects(audit.listForSupport(operator, supportCase, { ...supportFilters, branchId: b1.id }, randomUUID()), { status: 404 });
      fixture.grants.get(grantKey).expiresAt = new Date(0);
      await assert.rejects(audit.listForSupport(operator, supportCase, supportFilters, randomUUID()), { status: 404 });

      const raw = new AuditCapture(identity.keys.lookup, fixture.options.auditPolicy.capture);
      const fact = { tenantId: a.tenant, branchId: a1.id, action: "BRANCH_UPDATED", resourceId: a1.id, sourceId: randomUUID(),
        sourceVersion: 1, requestId: randomUUID(), actor: { kind: "MEMBER", memberId: a.membership, userId: a.actor.userId },
        reason: "UPDATED", changes: [{ field: "labelChanged", before: false, after: true }] };
      await assert.rejects(dbPort.transaction(tx => raw.append(tx, { ...fact, changes: [{ field: "salary", before: null, after: "1000" }] })), /Invalid audit fact/);
      await assert.rejects(dbPort.transaction(tx => raw.append(tx, { ...fact, changes: [{ field: "status", before: null, after: samplePii }] })), /Invalid audit fact/);
      await assert.rejects(dbPort.transaction(tx => raw.append(tx, { ...fact, providerPayload: { bank: "synthetic" } })), /Invalid audit fact/);
      await Promise.all([dbPort.transaction(tx => raw.append(tx, fact)), dbPort.transaction(tx => raw.append(tx, fact))]);
      assert.equal((await db.query("SELECT count(*)::int AS count FROM audit_logs WHERE tenant_id=$1 AND source_id=$2",
        [a.tenant, fact.sourceId])).rows[0].count, 1);
      await assert.rejects(dbPort.transaction(tx => raw.append(tx, { ...fact, changes: [] })), /already bound/);

      await db.query("CREATE FUNCTION fail_audit_fixture() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fixture unavailable'; END;$$");
      await db.query("CREATE TRIGGER fail_audit_fixture BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_audit_fixture()");
      try { await update(a, updated, "Should roll back").expect(500); }
      finally {
        await db.query("DROP TRIGGER fail_audit_fixture ON audit_logs");
        await db.query("DROP FUNCTION fail_audit_fixture()");
      }
      assert.equal((await a.send("get", "settings/branches/" + a1.id).expect(200)).body.name, samplePii);
      const detached = (await a.send("post", "settings/branches", { body: { code: "DETACH", name: "Detached",
        initialLocation: { code: "MAIN", name: "Stock", kind: "IN_STORE" } } }).expect(201)).body;
      await a.send("post", "settings/branches/" + detached.id + "/actions/remove", { body: {}, match: detached.version }).expect(200);
      const retired = (await a.send("get", listPath({ ...filters, branchId: detached.id })).expect(200)).body;
      assert.ok(retired.items.some(row => row.action === "BRANCH_REMOVED"));

      const stockStart = performance.now();
      await a.sku("STOCK-1", 2);
      fixture.fixture.authorities.get(a.tenant).branchLocations.set(a1.id, new Set([a1.primaryLocationId]));
      await withCommitWorker(app, async (_service, startWorker) => {
        const start = await startWorker();
        try {
          const source = await createPreview(a.send, ["STOCK-1," + a1.primaryLocationId + ",1.25,2000-01-01T00:00:00Z"],
            ["sku", "locationRef", "quantity", "effectiveAt"], "OPENING_STOCK", a1.id);
          const approved = await review(a.send, source);
          const { body } = await a.send("post", approved.path, approved.request).expect(202);
          const path = "import-commits/" + body.commitId;
          const done = await until(() => a.send("get", path), ["COMMITTED", "FAILED_NEEDS_REVIEW", "FAILED_RETRYABLE"]);
          assert.equal(done.status, "COMMITTED", done.errorCode);
          const reversal = randomUUID();
          await a.send("post", path + "/reverse", { match: done.version, body: { reasonCode: "IMPORT_ERROR", acknowledged: true } })
            .set("X-Request-Id", reversal).expect(200);
          const { body: inventory } = await a.send("get", listPath({ ...filters, branchId: a1.id, category: "INVENTORY", action: "STOCK_REVERSED" })).expect(200);
          assert.equal(inventory.items.length, 1);
          const corrected = (await a.send("get", "audit-logs/" + inventory.items[0].id).expect(200)).body;
          assert.equal(corrected.requestId, reversal);
          assert.equal(corrected.relatedDocument.kind, "STOCK_MOVEMENT");
          assert.deepEqual(corrected.changes.find(item => item.field === "quantity"), { field: "quantity", before: "1.25000000", after: "0" });
          assert.equal((await db.query("SELECT sum(quantity)::text AS quantity FROM fixture_opening_movements WHERE commit_id=$1", [body.commitId])).rows[0].quantity, "0.00000000");
        } finally { await start(); }
      });
      t.diagnostic("Stock import, reversal and scoped audit detail: " + (performance.now() - stockStart).toFixed(1) + " ms.");

      const exportInput = { format: "CSV", ...settings }, exportKey = randomUUID();
      const { body: prepared } = await a.send("post", "audit-logs/exports", { body: exportInput, key: exportKey }).expect(201);
      const artifact = (await db.query("SELECT payload FROM audit_exports WHERE id=$1", [prepared.exportId])).rows[0].payload;
      assert.ok(Buffer.isBuffer(artifact) && !artifact.includes(Buffer.from("BRANCH_UPDATED")));
      assert.equal((await a.send("post", "audit-logs/exports", { body: exportInput, key: exportKey }).expect(201)).body.exportId, prepared.exportId);
      await a.send("post", "audit-logs/exports", { body: { ...exportInput, action: "BRANCH_CREATED" }, key: exportKey }).expect(409);
      const target = prepared.downloadUrl.replace("/api/v1/", "");
      await b.send("get", target).expect(404);
      const sameUser = await session(a.actor.userId);
      await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
        + " VALUES($1,$2,$3,$4,2)", [sameUser.sessionId, sameUser.userId, a.tenant, a.membership]);
      await client(app, sameUser, origin)("get", target).expect(404);
      fixture.exports.delete(a.tenant);
      await a.send("get", target).expect(404);
      fixture.exports.add(a.tenant);
      const attempts = await Promise.all([a.send("get", target), a.send("get", target)]);
      assert.deepEqual(attempts.map(response => response.status).sort(), [200, 404]);
      const csv = attempts.find(response => response.status === 200);
      assert.match(csv.headers["content-type"], /^text\/csv/);
      assert.match(csv.headers["cache-control"], /no-store/);
      assert.ok(csv.text.includes("BRANCH_UPDATED") && !csv.text.includes(samplePii) && !csv.text.includes("STOCK_REVERSED"));
      const expired = (await a.send("post", "audit-logs/exports", { body: exportInput }).expect(201)).body;
      await db.query("UPDATE audit_exports SET created_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
        [expired.exportId]);
      await a.send("get", expired.downloadUrl.replace("/api/v1/", "")).expect(404);
      await a.send("post", "audit-logs/exports", { body: exportInput }).expect(201);
      assert.equal((await db.query("SELECT payload FROM audit_exports WHERE id=$1", [expired.exportId])).rows[0].payload, null);
      await a.send("get", target).expect(404);
      assert.equal((await db.query("SELECT payload FROM audit_exports WHERE id=$1", [prepared.exportId])).rows[0].payload, null);
      assert.equal((await db.query("SELECT count(*)::int AS count FROM audit_logs WHERE resource_id=$1", [prepared.exportId])).rows[0].count, 2);

      await assert.rejects(db.query("DELETE FROM audit_logs WHERE tenant_id=$1 AND id=$2", [a.tenant, change.id]), { code: "55000" });
      await assert.rejects(db.query("TRUNCATE audit_logs"), { code: "55000" });
      await db.query("GRANT SELECT,INSERT ON audit_logs TO " + localDatabase.runtimeUser);
      const runtime = pool(localDatabase.runtimeUrl);
      try {
        assert.equal((await runtime.query("SELECT id FROM audit_logs WHERE id=$1", [change.id])).rows.length, 1);
        await assert.rejects(runtime.query("UPDATE audit_logs SET changes='[]' WHERE id=$1", [change.id]), { code: "42501" });
        await assert.rejects(runtime.query("DELETE FROM audit_logs WHERE id=$1", [change.id]), { code: "42501" });
        await assert.rejects(runtime.query("TRUNCATE audit_logs"), { code: "42501" });
      } finally { await runtime.end(); }

      await db.query("INSERT INTO audit_logs(tenant_id,id,branch_id,category,action,resource_kind,resource_id,actor_kind,reason_code,"
        + "request_id,changes,source_domain,source_id,source_version,fingerprint)"
        + " SELECT $1,gen_random_uuid(),$2,'SETTINGS','BRANCH_UPDATED','BRANCH',$2,'SYSTEM','UPDATED',$2::uuid::text,'[]','BRANCH',gen_random_uuid(),1,repeat('0',64)"
        + " FROM generate_series(1,10000)", [a.tenant, a1.id]);
      const exportCount = () => db.query("SELECT count(*)::int AS count FROM audit_exports WHERE tenant_id=$1", [a.tenant]);
      const before = (await exportCount()).rows[0].count;
      await a.send("post", "audit-logs/exports", { body: exportInput }).expect(422);
      assert.equal((await exportCount()).rows[0].count, before);
      const result = (await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id,category,action FROM audit_logs WHERE tenant_id=$1 AND branch_id=$2"
        + " ORDER BY occurred_at DESC,id DESC LIMIT 25", [a.tenant, a1.id])).rows[0]["QUERY PLAN"][0];
      t.diagnostic("10,000-event scoped branch query: " + result["Execution Time"] + " ms.");
    });
  });
