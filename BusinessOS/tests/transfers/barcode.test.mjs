import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { origin, setup, seed, root } from "./fixture.mjs";
import { labelledTransfer } from "./barcode-fixture.mjs";

test("TR09-BC03-B/C scoped labels, exhausted lines and idempotent stock legs", { timeout: 240000 }, async t => {
  const config = setup();
  await withWorkspaceFixture({ origin, ...config }, async f => {
    const a = await labelledTransfer(f, config, origin);
    const b = await seed(f, config, "Tenant A");
    const pick = a.picker.send, receive = a.receiver.send;
    const id = await a.prepare("5", "approve");
    const view = async () => (await a.detail(id).expect(200)).body.lines[0];
    const lineId = (await view()).lineId;
    const lookup = (send, leg, code = "00017", key = id) =>
      send("get", root + "/" + key + "/lookup/barcode").query({ leg, code });
    const facts = async () => (await f.db.query(
      "SELECT (SELECT count(*)::int FROM transfer_commands WHERE transfer_id=$1) commands," +
      "(SELECT count(*)::int FROM transfer_entries WHERE transfer_id=$1) entries," +
      "(SELECT count(*)::int FROM outbox_events WHERE aggregate_type='STOCK_TRANSFER' AND aggregate_id=$1) events," +
      "(SELECT count(*)::int FROM stock_movements WHERE tenant_id=$2 AND reference LIKE 'TRF/%') movements",
      [id, a.tenantId])).rows[0];
    const before = await facts();
    const start = performance.now();
    for (const code of ["00017", "alt+7", "00017"]) {
      const match = await lookup(pick, "PICK", code).expect(200);
      assert.deepEqual(match.body, { lineId, leg: "PICK", version: 2 });
      assert.match(match.headers["cache-control"], /no-store/);
    }
    t.diagnostic("Three source checks in " + (performance.now() - start).toFixed(1) + " ms");
    const unknown = await lookup(pick, "PICK", "17").expect(404);
    const outside = await lookup(pick, "PICK", "00018").expect(404);
    assert.equal(unknown.body.message, outside.body.message);
    assert.deepEqual(unknown.body.details, outside.body.details);
    await lookup(pick, "PICK", "BOWL").expect(404);
    await lookup(pick, "PICK", "x".repeat(49)).expect(400);
    await lookup(pick, "PICK").query({ locationId: a.otherBranch.locationId }).expect(400);
    await pick("get", root + "/" + id + "/lookup/barcode?leg=PICK&code=00017&code=00017").expect(400);
    await lookup(pick, "DISPATCH").expect(400);
    await lookup(b.picker.send, "PICK").expect(404);
    await lookup(a.send, "PICK").expect(403);
    await lookup(receive, "PICK").expect(403);
    await lookup(receive, "RECEIVE").expect(409);
    config.paused.add(a.tenantId);
    await lookup(pick, "PICK").expect(503);
    config.paused.delete(a.tenantId);
    assert.deepEqual(await facts(), before);
    assert.equal((await view()).source.available, "10");
    await a.act(id, "pick");
    await lookup(pick, "PICK").expect(409);
    const replay = async (action, send, input) => {
      const detail = await a.detail(id, send).expect(200);
      const key = randomUUID();
      const run = () => a.command(id, action, { expectedVersion: detail.body.version, ...input }, detail.headers.etag, key);
      const first = await run().expect(200);
      assert.deepEqual((await run().expect(200)).body, first.body);
    };
    await replay("dispatch", pick, {});
    const sent = await view();
    assert.deepEqual([sent.source.available, sent.destination.available, sent.outstanding], ["5", "0", "5"]);
    a.route.grants[a.picker.id].push("RECEIVE");
    await lookup(pick, "RECEIVE").expect(403);
    assert.deepEqual((await lookup(receive, "RECEIVE").expect(200)).body, { lineId, leg: "RECEIVE", version: 4 });
    await replay("receive", receive, { deliveryRef: "D1", reason: "PARTIAL_DELIVERY", lines: [{ lineId, accepted: "3", damaged: "0" }] });
    assert.equal((await lookup(receive, "RECEIVE", "Alt+7").expect(200)).body.version, 5);
    assert.equal((await view()).outstanding, "2");
    await a.act(id, "receive", { deliveryRef: "D2", reason: "COMPLETE", lines: [{ lineId, accepted: "3", damaged: "0" }] }, 409);
    await replay("receive", receive, { deliveryRef: "D2", reason: "DAMAGED", lines: [{ lineId, accepted: "1", damaged: "1" }] });
    await lookup(receive, "RECEIVE").expect(404);
    const final = await view();
    assert.deepEqual([final.outstanding, final.destination.available, final.damaged], ["0", "4", "1"]);
    assert.deepEqual(await facts(), { commands: 6, entries: 4, events: 6, movements: 3 });
    await a.act(id, "resolve", { reason: "DAMAGE_SEGREGATED" });
    await lookup(receive, "RECEIVE").expect(409);

    // Keep another line open so the receipt leg is valid while the first line is exhausted.
    await f.db.query("UPDATE catalog_variants SET one_piece=false WHERE tenant_id=$1 AND id=$2", [a.tenantId, a.second]);
    config.units.set(a.tenantId + a.second, { unit: "KG", scale: 3 });
    const second = { variantId: a.second, quantity: "1" };
    await a.post({ ...second, reference: "SECOND" }).expect(201);
    const multi = await a.prepare("1", "dispatch", { lines: [{ variantId: a.id, quantity: "1" }, second] });
    const first = await lookup(receive, "RECEIVE", "00017", multi).expect(200);
    await a.act(multi, "receive", { deliveryRef: "D3", reason: "PARTIAL_DELIVERY",
      lines: [{ lineId: first.body.lineId, accepted: "1", damaged: "0" }] });
    await lookup(receive, "RECEIVE", "00017", multi).expect(404);
    await lookup(receive, "RECEIVE", "00018", multi).expect(200);
    await f.db.query("UPDATE catalog_variants SET barcode=NULL WHERE tenant_id=$1 AND id=$2", [a.tenantId, a.second]);
    await lookup(receive, "RECEIVE", "00018", multi).expect(404);
    await f.db.query("UPDATE catalog_variants SET barcode='00019' WHERE tenant_id=$1 AND id=$2", [a.tenantId, a.second]);
    await lookup(receive, "RECEIVE", "00019", multi).expect(200);
    await f.db.query("UPDATE role_assignments SET expires_at=now()+interval '1 second' WHERE membership_id=$1 AND branch_id=$2",
      [a.receiver.id, a.position.branchId]);
    await f.db.query("SELECT pg_sleep(1.1)");
    await lookup(receive, "RECEIVE", "00019", multi).expect(404);
    await a.detail(multi, receive).expect(404);
  });
});
