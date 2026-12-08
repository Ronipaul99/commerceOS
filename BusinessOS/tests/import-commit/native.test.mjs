import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { until } from "../imports/fixtures.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { client, commitFixture, createPreview, review, setup, withCommitWorker } from "./fixtures.mjs";

const origin = "https://workspace.example.test";
const header = ["sku", "locationRef", "quantity", "effectiveAt", "unitCost", "currency"];
const product = ["sku", "name", "unit"];
const day = "2000-01-01T00:00:00Z";
const completed = ["COMMITTED", "COMMITTED_WITH_EXCLUSIONS", "FAILED_NEEDS_REVIEW", "FAILED_RETRYABLE"];
const balance = (db, id) => db.query("SELECT quantity::text FROM fixture_stock_balances WHERE sku_id=$1", [id]);
const readReceipt = async (send, path) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await send("get", path);
    if (response.status !== 503) return response;
    await setTimeout(250);
  }
  return send("get", path);
};

test("M028-01–05: exact posting, explicit exclusions, durable replay, isolation and safe reversal", { timeout: 210_000 }, async t => {
  const fixture = commitFixture();
  await withWorkspaceFixture({ origin, ...fixture.options }, async context => {
    const { app, db, version, session } = context;
    await withCommitWorker(app, async (service, startWorker) => {
      const a = await setup(context, fixture, "Tenant A"), b = await setup(context, fixture, "Tenant B");
      const staff = await session(), basic = await session(a.actor.userId, false);
      await seedBrowserMember(context, a.tenant, staff, "MEMBER");
      await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
        + " VALUES($1,$2,$3,$4,2)", [basic.sessionId, basic.userId, a.tenant, a.membership]);
      const send = client(app, a.actor, origin), foreign = client(app, b.actor, origin), ordinary = client(app, basic, origin);
      const branch = (await send("post", "settings/branches", { body: { code: "A", name: "Tenant A Branch",
        initialLocation: { code: "A1", name: "Stock A", kind: "IN_STORE" } } }).expect(201)).body;
      const otherBranch = (await foreign("post", "settings/branches", { body: { code: "B", name: "Tenant B Branch",
        initialLocation: { code: "B1", name: "Stock B", kind: "IN_STORE" } } }).expect(201)).body;
      await db.query("INSERT INTO fixture_branch(id,tenant_id,code) VALUES($1,$2,'A')", [branch.id, a.tenant]);
      fixture.authorities.get(a.tenant).branchLocations.set(branch.id, new Set([branch.primaryLocationId]));
      const openedSku = await a.sku("Z-OPEN", 2), newSku = await a.sku("A-NEW", 2);
      const line = (sku, quantity, location = branch.primaryLocationId) => [sku, location, quantity, day, "0.05", "USD"].join(",");
      const source = await createPreview(send, [line("Z-OPEN", "1.25"), line("A-NEW", "2", otherBranch.primaryLocationId),
        line("A-NEW", "0")], header, "OPENING_STOCK", branch.id);
      await foreign("get", source.path + "/commit-review").expect(404);
      await client(app, staff, origin)("get", source.path + "/commit-review").expect(403);
      const selected = await review(send, source, "ELIGIBLE_ROWS_ONLY");
      assert.deepEqual(selected.response.allowedPolicies, ["ELIGIBLE_ROWS_ONLY"]);
      assert.equal(selected.response.eligibleCount, 1);
      assert.equal(selected.response.rejectedCount, 2);
      await ordinary("post", selected.path, selected.request).expect(403);
      await send("post", selected.path, { ...selected.request, csrf: "wrong" }).expect(403);
      await send("post", selected.path, { ...selected.request, match: 1 }).expect(409);
      await send("post", selected.path, { ...selected.request, body: { ...selected.request.body, policy: "ALL_ROWS" } }).expect(422);
      await send("post", selected.path, { ...selected.request, body: { ...selected.request.body, excludedCount: 1 } }).expect(422);
      assert.equal((await balance(db, openedSku)).rows.length, 0);
      const started = performance.now();
      const [first, duplicate] = await Promise.all([send("post", selected.path, selected.request).expect(202),
        send("post", selected.path, selected.request).expect(202)]);
      const id = first.body.commitId;
      assert.equal(id, duplicate.body.commitId);
      const path = "import-commits/" + id;
      await send("post", selected.path, { ...selected.request, key: randomUUID() }).expect(409);
      await foreign("get", path).expect(404);
      await send("get", path + "/rows?cursor=5.a").expect(400);
      assert.equal((await send("get", source.path + "/commit-review").expect(200)).body.existingCommitId, id);
      const stop = await startWorker();
      try {
        const posted = await until(() => send("get", path), completed);
        assert.equal(posted.status, "COMMITTED_WITH_EXCLUSIONS", posted.errorCode);
        assert.equal(posted.postedCount, 1);
        assert.equal(posted.excludedCount, 2);
        assert.equal((await balance(db, openedSku)).rows[0].quantity, "1.25000000");
        const provenance = (await send("get", path + "/rows?limit=1").expect(200)).body;
        assert.equal(provenance.items[0].destinationId, openedSku);
        assert.ok(provenance.items[0].movementId);
        assert.ok(provenance.nextCursor);
        await send("get", path + "/rows?status=EXCLUDED&cursor=" + encodeURIComponent(provenance.nextCursor)).expect(400);
        const rejected = (await send("get", path + "/rows?status=EXCLUDED").expect(200)).body.items;
        assert.equal(rejected.length, 2);
        assert.ok(rejected.every(row => row.destinationId === null && row.movementId === null));
        const published = await db.query("SELECT event_type,branch_id FROM outbox_events WHERE aggregate_id=$1", [id]);
        assert.deepEqual(published.rows, [{ event_type: "import.commit.completed", branch_id: branch.id }]);
        await service.process({ tenant: a.tenant, job: id, generation: 1 });
        const movement = (await db.query("SELECT id,quantity::text,cost_minor::text,currency FROM fixture_opening_movements WHERE commit_id=$1", [id])).rows;
        assert.deepEqual(movement, [{ id: provenance.items[0].movementId, quantity: "1.25000000", cost_minor: "5", currency: "USD" }]);
        await assert.rejects(db.query("DELETE FROM fixture_opening_movements WHERE id=$1", [movement[0].id]), { code: "55000" });
        t.diagnostic("PostgreSQL " + version + ", one selected row and two exclusions posted and reconciled in " + (performance.now() - started).toFixed(1) + " ms.");

        const conflict = await review(send, await createPreview(send, [line("A-NEW", "5"), line("Z-OPEN", "7")], header,
          "OPENING_STOCK", branch.id));
        const next = (await send("post", conflict.path, conflict.request).expect(202)).body;
        const failed = await until(() => readReceipt(send, "import-commits/" + next.commitId), completed);
        assert.equal(failed.status, "FAILED_NEEDS_REVIEW", failed.errorCode);
        assert.equal(failed.errorCode, "IMPORT_POSTING_CONFLICT");
        assert.equal(failed.postedCount, 0);
        assert.equal((await balance(db, newSku)).rows.length, 0);
        assert.equal((await db.query("SELECT count(*)::int AS n FROM outbox_events WHERE aggregate_id=$1", [next.commitId])).rows[0].n, 0);

        await db.query("UPDATE fixture_stock_balances SET reserved=1 WHERE sku_id=$1", [openedSku]);
        const reverse = { match: posted.version, key: randomUUID(), body: { reasonCode: "IMPORT_ERROR", acknowledged: true } };
        assert.equal((await send("post", path + "/reverse", reverse).expect(409)).body.code, "IMPORT_COMPENSATION_REQUIRED");
        await db.query("UPDATE fixture_stock_balances SET reserved=0, referenced=true WHERE sku_id=$1", [openedSku]);
        await send("post", path + "/reverse", reverse).expect(409);
        await db.query("UPDATE fixture_stock_balances SET referenced=false WHERE sku_id=$1", [openedSku]);
        const reversed = (await send("post", path + "/reverse", reverse).expect(200)).body;
        assert.equal(reversed.status, "REVERSED");
        assert.equal(reversed.reversedCount, 1);
        assert.equal((await send("post", path + "/reverse", reverse).expect(200)).body.version, reversed.version);
        assert.equal((await balance(db, openedSku)).rows[0].quantity, "0.00000000");
        assert.deepEqual((await db.query("SELECT count(*)::int AS n,sum(quantity)::text AS quantity FROM fixture_opening_movements WHERE commit_id=$1",
          [id])).rows, [{ n: 2, quantity: "0.00000000" }]);

        const contact = await review(send, await createPreview(send, ["PERSON-1,Synthetic Contact,fixture@example.test"],
          ["reference", "name", "email"], "CUSTOMERS"));
        const customer = (await send("post", contact.path, contact.request).expect(202)).body;
        assert.equal((await until(() => send("get", "import-commits/" + customer.commitId), completed)).status, "COMMITTED");
        const customerRows = (await send("get", "import-commits/" + customer.commitId + "/rows").expect(200)).body;
        assert.ok(!JSON.stringify(customerRows).includes("fixture@example.test"));
        const possibleMatch = await createPreview(send, ["PERSON-1,Synthetic Contact,changed@example.test"],
          ["reference", "name", "email"], "CUSTOMERS");
        assert.equal((await review(send, possibleMatch)).response.warningCount, 1);

        const supplier = await review(send, await createPreview(send, ["PERSON-1,Synthetic Supplier"],
          ["reference", "name"], "SUPPLIERS"));
        const supplierReceipt = (await send("post", supplier.path, supplier.request).expect(202)).body;
        assert.equal((await until(() => send("get", "import-commits/" + supplierReceipt.commitId), completed)).status, "COMMITTED");
        assert.equal((await db.query("SELECT count(*)::int AS n FROM fixture_import_entities WHERE tenant_id=$1 AND normal_key='PERSON-1'",
          [a.tenant])).rows[0].n, 2);

        const variant = await review(send, await createPreview(send, ["A-NEW,VAR-1,Synthetic Variant"],
          ["parentSku", "sku", "name"], "VARIANTS"));
        const variantReceipt = (await send("post", variant.path, variant.request).expect(202)).body;
        assert.equal((await until(() => send("get", "import-commits/" + variantReceipt.commitId), completed)).status, "COMMITTED");
        assert.deepEqual((await db.query("SELECT parent_id,unit,quantity_scale FROM fixture_import_entities WHERE source_commit_id=$1",
          [variantReceipt.commitId])).rows, [{ parent_id: newSku, unit: "EA", quantity_scale: 2 }]);
      } finally { await stop(); }

      const batch = Array.from({ length: 251 }, (_, i) => ["B-" + i, "Fixture product", "EA"].join(","));
      const ready = await review(send, await createPreview(send, batch, product));
      const queued = (await send("post", ready.path, ready.request).expect(202)).body;
      const [claim] = await service.claim(1);
      assert.equal(claim.job, queued.commitId);
      // Simulate a dispatcher that claims the receipt but never gets it to Redis.
      await db.query("UPDATE import_commits SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1", [queued.commitId]);
      await service.process(claim);
      const restarted = await startWorker();
      try {
        const start = performance.now();
        const recovered = await until(() => readReceipt(send, "import-commits/" + queued.commitId), completed);
        assert.equal(recovered.status, "COMMITTED", recovered.errorCode);
        assert.equal(recovered.postedCount, 251);
        assert.equal((await db.query("SELECT count(*)::int AS n FROM fixture_import_entities WHERE source_commit_id=$1", [queued.commitId])).rows[0].n, 251);
        t.diagnostic("251-row two-chunk receipt recovered after lease expiry and published in " + (performance.now() - start).toFixed(1) + " ms.");
        const lookup = (await db.query("EXPLAIN (ANALYZE, FORMAT JSON) SELECT row_number,status FROM import_commit_rows"
          + " WHERE tenant_id=$1 AND commit_id=$2 AND row_number>0 AND status='POSTED' ORDER BY row_number LIMIT 25",
        [a.tenant, queued.commitId])).rows[0]["QUERY PLAN"][0];
        t.diagnostic("Posted-row page query took " + lookup["Execution Time"] + " ms (" + lookup.Plan["Node Type"] + ").");
      } finally { await restarted(); }

      const cancelled = await review(send, await createPreview(send, ["CANCEL,Fixture,EA"], product));
      const waiting = (await send("post", cancelled.path, cancelled.request).expect(202)).body;
      const cancelPath = "import-commits/" + waiting.commitId + "/cancel";
      const command = { match: waiting.version, key: randomUUID(), body: {} };
      assert.equal((await send("post", cancelPath, command).expect(200)).body.status, "CANCELLED");
      assert.equal((await send("post", cancelPath, command).expect(200)).body.status, "CANCELLED");
      assert.equal((await service.claim(1)).length, 0);

      const retry = await review(send, await createPreview(send, ["RETRY,Fixture,EA"], product));
      const retryable = (await send("post", retry.path, retry.request).expect(202)).body;
      const retryPath = "import-commits/" + retryable.commitId;
      const storage = fixture.options.importPolicy.storage, read = storage.read;
      storage.read = async () => { throw new Error("Synthetic storage interruption"); };
      const retryWorker = await startWorker();
      try {
        const interrupted = await until(() => readReceipt(send, retryPath), completed);
        assert.equal(interrupted.status, "FAILED_RETRYABLE", interrupted.errorCode);
        assert.equal(interrupted.postedCount, 0);
        storage.read = read;
        const command = { match: interrupted.version, body: {}, key: randomUUID() };
        await ordinary("post", retryPath + "/retry", command).expect(403);
        await send("post", retryPath + "/retry", command).expect(202);
        assert.equal((await until(() => readReceipt(send, retryPath), completed)).status, "COMMITTED");
      } finally {
        storage.read = read;
        await retryWorker();
      }

      const expired = await review(send, await createPreview(send, ["EXPIRED,Fixture,EA"], product));
      const expiredReceipt = (await send("post", expired.path, expired.request).expect(202)).body;
      await db.query("UPDATE import_commits SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [expiredReceipt.commitId]);
      await service.expire();
      const expiredView = (await send("get", "import-commits/" + expiredReceipt.commitId).expect(200)).body;
      assert.equal(expiredView.errorCode, "IMPORT_APPROVAL_EXPIRED");
      assert.equal(expiredView.postedCount, 0);

      const revoked = await review(foreign, await createPreview(foreign, ["REVOKED,Fixture,EA"], product));
      const revokedReceipt = (await foreign("post", revoked.path, revoked.request).expect(202)).body;
      await db.query("UPDATE tenant_memberships SET status='SUSPENDED' WHERE tenant_id=$1 AND id=$2", [b.tenant, b.membership]);
      const [revokedClaim] = await service.claim(1);
      assert.equal(revokedClaim.job, revokedReceipt.commitId);
      await service.process(revokedClaim);
      assert.deepEqual((await db.query("SELECT status,error_code,posted_count FROM import_commits WHERE tenant_id=$1 AND id=$2",
        [b.tenant, revokedReceipt.commitId])).rows, [{ status: "FAILED_NEEDS_REVIEW", error_code: "IMPORT_APPROVAL_REVOKED", posted_count: 0 }]);
    });
  });
});
