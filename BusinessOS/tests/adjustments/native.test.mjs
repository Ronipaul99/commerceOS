import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {origin,setup,seed,root} from "./fixture.mjs";
import {hold,bind} from "../reservations/fixture.mjs";
import {Reservations} from "../../apps/api/dist/inventory/reservations.js";

test("ADJ07-02 pending damage protects commitments, approved correction is paired and audited",{timeout:180000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config);
    await a.post({quantity:"5"}).expect(201);
    const first=(await hold(a,a.add()).expect(201)).body.reservation;
    await fixture.dbPort.transaction(tx=>fixture.app.get(Reservations).consume(tx,config.caller,bind(a,first),randomUUID()));
    await hold(a,a.add(),"2").expect(201);
    const verify=async(h,d,q,free)=>{
      const s=(await a.positions().expect(200)).body.items[0];
      assert.deepEqual([s.onHand,s.reserved,s.allocated,s.pendingDamage,s.quarantined,s.available],[h,"2","1",d,q,free]);
    };
    await verify("5","0","0","2");
    const input=await a.damage(),key=randomUUID();
    const response=await a.submit(input,key);
    assert.equal(response.status,201,JSON.stringify(response.body));
    const id=response.body.requestId;
    await verify("5","1","0","1");
    await hold(a,a.add(),"2").expect(409);
    await a.post({operation:"ISSUE",expectedVersion:1,reference:"USE",quantity:"2"}).expect(409);
    const current=await a.detail(id).expect(200);
    const approved=await a.decide(id,current.headers.etag);
    assert.equal(approved.status,200,JSON.stringify(approved.body));
    assert.equal(approved.body.status,"POSTED");
    await verify("4","0","1","1");
    assert.deepEqual((await a.submit(input,key).expect(201)).body,response.body);
    const entry=(await a.list("adjustment-journal").expect(200)).body.items[0];
    assert.equal(entry.id,approved.body.entryId);
    assert.equal(entry.signedSellable,"-1");
    assert.equal(entry.signedQuarantine,"1");
    await a.send("post","inventory/adjustments",{...a.position,reference:"FIX",expectedVersion:2,
      reversesId:entry.movementId,reasonCode:"ENTRY_ERROR"}).expect(409);
    const correction={...await a.base(),kind:"CORRECTION",sourceType:"DISPOSITION",sourceId:id,reasonCode:"ENTRY_ERROR"};
    await a.submit(correction).expect(404);
    a.p.verifiedErrors.push(id);
    const fix=(await a.submit(correction).expect(201)).body.requestId;
    await a.approve(fix);
    await verify("5","0","0","2");
    assert.equal((await fixture.db.query("SELECT count(*) FROM audit_logs WHERE resource_id=$1",[fix])).rows[0].count,"2");
    assert.equal((await a.reviewer("get",root+"?status=POSTED").expect(200)).body.items.length,2);
    const movement=await a.post({quantity:"1",expectedVersion:3,reference:"EXTRA"}).expect(201);
    const sourceId=movement.body.id;
    assert.ok(sourceId);
    const manual={...await a.base(),kind:"CORRECTION",sourceType:"MOVEMENT",sourceId,reasonCode:"ENTRY_ERROR"};
    const [legacy,one,two]=await Promise.all([
      a.send("post","inventory/adjustments",{...a.position,reference:"OLD",expectedVersion:4,
        reversesId:sourceId,reasonCode:"ENTRY_ERROR"}),a.submit(manual),a.submit(manual)]);
    assert.equal(legacy.status,409);
    assert.deepEqual([one.status,two.status].sort(),[201,409]);
    const corrected=await a.approve((one.status===201?one:two).body.requestId);
    assert.equal(corrected.status,"POSTED");
    await verify("5","0","0","2");
    assert.equal((await fixture.db.query("SELECT count(*) FROM stock_movements WHERE reverses_id=$1",[sourceId])).rows[0].count,"1");
  });
});
