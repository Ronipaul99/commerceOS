import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { api } from "../inventory/fixture.mjs";
import { origin, setup, seed, root } from "./fixture.mjs";
import { barcodeCount } from "./barcode-fixture.mjs";

test("CNT08-BC03-A/B assigned line lookup, replay, competing saves and blind verification", { timeout: 210000 }, async () => {
  const config = setup();
  await withWorkspaceFixture({ origin, ...config }, async fixture => {
    const { a, id, line } = await barcodeCount(fixture, config, origin, { dual: true });
    const b = await seed(fixture, config, "Tenant B");
    const lookup = (code, send = a.count, count = id) =>
      send("get", root + "/" + count + "/lookup/barcode?code=" + encodeURIComponent(code));
    const saves = async () => (await fixture.db.query(
      "SELECT count(*)::int AS n FROM stock_count_commands WHERE count_id=$1 AND action='SAVE'", [id])).rows[0].n;
    const match = { lineId: line.id, round: 1, version: 1, canTally: true };
    for (const code of ["00017", "alt+7", "00017"]) {
      assert.deepEqual((await lookup(code).expect(200)).body, match);
    }
    await lookup("17").expect(404);
    await lookup("BOWL").expect(404);
    await lookup("x".repeat(49)).expect(400);
    await lookup("00017").query({ locationId: a.otherBranch.locationId }).expect(400);
    await lookup("00017", b.count).expect(404);
    await lookup("00017", a.send).expect(403);
    await lookup("00017", a.review).expect(403);
    await lookup("00017", a.verify).expect(409);
    await a.count("get", "catalog/products/lookup/barcode?code=00017").expect(403);
    config.stopped.add(a.tenantId);
    await lookup("00017").expect(409);
    config.stopped.delete(a.tenantId);
    assert.equal(await saves(), 0);

    const session = await fixture.session(a.first.userId);
    await fixture.db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version) " +
      "VALUES($1,$2,$3,$4,2)", [session.sessionId, session.userId, a.tenantId, a.counter]);
    const concurrent = api(fixture.app, origin, session);
    const first = { expectedVersion: 1, quantity: "1" };
    const keys = [randomUUID(), randomUUID()];
    const race = await Promise.all([a.count, concurrent].map((send, i) => a.save(id, line.id, first, send, keys[i])));
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    const winner = race.findIndex(r => r.status === 200);
    const replay = await a.save(id, line.id, first, a.count, keys[winner]).expect(200);
    assert.deepEqual(replay.body, race[winner].body);
    assert.equal(await saves(), 1);
    const next = (await lookup("00017").expect(200)).body;
    await a.save(id, next.lineId, { expectedVersion: next.version, quantity: "2" }).expect(200);
    assert.equal(await saves(), 2);
    await a.save(id, line.id, { expectedVersion: 3, quantity: "1" }).expect(200);
    const single = (await lookup("00018").expect(200)).body;
    assert.equal(single.canTally, true);
    await a.save(id, single.lineId, { expectedVersion: 4, quantity: "1" }).expect(200);
    assert.equal((await lookup("00018").expect(200)).body.canTally, false);
    await a.save(id, single.lineId, { expectedVersion: 5, quantity: "2" }).expect(422);
    await a.change(id, "submit", { expectedVersion: 5 }).expect(200);
    await lookup("00017").expect(409);
    assert.deepEqual((await lookup("00017", a.verify).expect(200)).body, { ...match, version: 6 });
    assert.equal((await lookup("00018", a.verify).expect(200)).body.canTally, true);
    assert.ok((await a.detail(id, a.verify)).body.lines.every(item => item.quantity === null));
    delete a.policy.counters[a.verifier];
    await lookup("00017", a.verify).expect(404);
    await a.change(id, "cancel", { expectedVersion: 6, reason: "COUNT_CANCELLED" }, a.send).expect(200);
    a.policy.counters[a.verifier] = "Second counter";
    const cycle = (await a.create().expect(201)).body.countId;
    await lookup("00017", a.count, cycle).expect(200);
    // This label exists in the same tenant but was excluded from the cycle.
    const outside = await lookup("00018", a.count, cycle).expect(404);
    const missing = await lookup("not-present", a.count, cycle).expect(404);
    assert.equal(outside.body.message, missing.body.message);
    assert.deepEqual(outside.body.details, missing.body.details);
    await fixture.db.query("UPDATE catalog_variants SET barcode=NULL WHERE tenant_id=$1 AND id=$2",
      [a.tenantId, a.id]);
    await lookup("00017", a.count, cycle).expect(404);
    assert.equal((await a.read().expect(200)).body.items[0].onHand, "17");
    assert.equal((await fixture.db.query("SELECT count(*)::int AS n FROM stock_movements")).rows[0].n, 1);
  });
});
