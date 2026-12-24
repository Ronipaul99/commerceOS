import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { origin, seed, setup } from "./fixture.mjs";

test("INV05-02/03/05 atomic receipt, isolation, correction, exact replay and races", {timeout:240000}, async t => {
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const {db}=fixture;
    const a=await seed(fixture,config,"Tenant A"), b=await seed(fixture,config,"Tenant B");
    const first=await a.read().expect(200);
    assert.equal(first.body.items[0].status,"EMPTY");
    const key=randomUUID();
    const results=await Promise.all(Array.from({length:50},()=>a.post({},key)));
    t.diagnostic(JSON.stringify(results.reduce((counts,r)=>({...counts,[r.status]:(counts[r.status]??0)+1}),{})));
    for (const result of results) {
      assert.equal(result.status,201,JSON.stringify(result.body));
      assert.deepEqual(result.body,results[0].body);
    }
    const receipt=results[0].body;
    assert.equal(receipt.quantityAfter,"1.25");
    assert.equal(receipt.signedQuantity,"1.25");
    for(const table of ["stock_movements","stock_balances","audit_logs WHERE action='STOCK_RECEIVED'","outbox_events WHERE event_type='inventory.movement_posted'"]) {
      assert.equal((await db.query("SELECT count(*) FROM "+table)).rows[0].count,"1");
    }
    const balance=(await a.read().expect(200)).body.items[0];
    assert.deepEqual([balance.available,balance.reserved,balance.onHand,balance.journalTotal],["1.25","0","1.25","1.25"]);
    await b.post().expect(201);
    await b.post({...a.position}).expect(404);
    await a.post({locationId:a.positions[1].locationId}).expect(404);
    await a.post({variantId:b.id}).expect(404);
    await a.post({tenantId:b.tenantId}).expect(400);
    await a.post({quantity:"1.2345",reference:"EXCESS"}).expect(422);
    await a.post({quantity:"2"},key).expect(409);
    await a.post().expect(409);
    await a.post({operation:"OPENING",reference:"OPEN"}).expect(409);
    const issue={operation:"ISSUE",reference:"USE",expectedVersion:1};
    assert.equal((await a.post({...issue,quantity:"1.251"}).expect(409)).body.code,"INSUFFICIENT_STOCK");
    const issued=(await a.post({...issue,quantity:"0.25"}).expect(201)).body;
    const correct=ref=>a.send("post","inventory/adjustments",{...a.position,expectedVersion:2,
      reference:ref,reversesId:issued.id,reasonCode:"ENTRY_ERROR"});
    assert.equal((await correct("FIX").expect(201)).body.quantityAfter,"1.25");
    await correct("FIX2").expect(409);
    assert.deepEqual((await a.post({},key).expect(201)).body,receipt);
    const history="inventory/movements?"+a.query+"&limit=1";
    const page=(await a.send("get",history).expect(200)).body;
    assert.equal(page.items[0].version,3);
    assert.equal((await a.send("get",history+"&cursor="+page.nextCursor).expect(200)).body.items[0].version,2);
    await a.send("get",history+"&cursor="+page.nextCursor+"x").expect(400);
    for(const sql of ["UPDATE stock_movements SET version=20","DELETE FROM stock_movements","TRUNCATE stock_movements CASCADE","UPDATE stock_balances SET on_hand=0"]) {
      await assert.rejects(db.query(sql),/append-only/);
    }
    await assert.rejects(db.query("UPDATE catalog_variants SET one_piece=true WHERE id=$1",[a.id]),{code:"P0305"});
    await assert.rejects(db.query("UPDATE catalog_variants SET status='ARCHIVED' WHERE id=$1",[a.id]),{code:"P0305"});
    const piece={variantId:a.second,quantity:"1"};
    const race=await Promise.all(a.positions.map((p,i)=>a.post({...piece,...p,reference:"ONE"+i})));
    assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
    const winner=a.positions[race.findIndex(r=>r.status===201)];
    const issues=await Promise.all([1,2].map(i=>a.post({...piece,...winner,...issue,reference:"OUT"+i})));
    assert.deepEqual(issues.map(r=>r.status).sort(),[201,409]);
    const opens=await Promise.all([1,2].map(i=>b.post({...piece,variantId:b.second,operation:"OPENING",reference:"INIT"+i})));
    assert.deepEqual(opens.map(r=>r.status).sort(),[201,409]);
    config.allowed.delete(a.tenantId);
    await a.post({},key).expect(404);
  });
});
