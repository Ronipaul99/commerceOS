import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {Reservations} from "../../apps/api/dist/inventory/reservations.js";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {origin,setup,seed,hold,release,bind,path} from "./fixture.mjs";

test("RES06-04/09 consumption, release races and atomic SC-02 allocation handoff",{timeout:210000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const {db,app,dbPort}=fixture, service=app.get(Reservations);
    const a=await seed(fixture,config);
    const entry=(await a.post({quantity:"5"}).expect(201)).body;
    const row=(await hold(a,a.add()).expect(201)).body.reservation;
    const binding=bind(a,row), key=randomUUID();
    const consume=(target=binding,caller=config.caller)=>dbPort.transaction(tx=>service.consume(tx,caller,target,key));
    await assert.rejects(consume(binding,{}),e=>e.status===403);
    for(const change of [{sourceId:randomUUID()},{quantity:"0.5"},{locationId:randomUUID()}])
      await assert.rejects(consume({...binding,...change}),e=>e.status===403);
    await assert.rejects(dbPort.transaction(async tx=>{
      await service.consume(tx,config.caller,binding,key);
      throw new Error("destination failed");
    }),/destination failed/);
    assert.equal((await a.read()).body.items[0].reserved,"1");
    const receipt=await consume();
    assert.equal(receipt.reservation.state,"CONSUMED");
    assert.deepEqual(await consume(),receipt);
    await release(a,row.id).expect(409);
    assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"1");
    const next=(await hold(a,a.add(),"2").expect(201)).body.reservation;
    await assert.rejects(dbPort.transaction(tx=>service.consume(tx,config.caller,
      {...bind(a,next),allocationLineId:binding.allocationLineId},randomUUID())),e=>e.status===409);
    const verify=async(onHand,available)=>{
      const value=(await a.read()).body.items[0];
      assert.deepEqual([value.onHand,value.reserved,value.allocated,value.available],[onHand,"2","1",available]);
    };
    await verify("5","2");
    await a.send("post","inventory/adjustments",{...a.position,reference:"FIX",expectedVersion:1,
      reversesId:entry.id,reasonCode:"ENTRY_ERROR"}).expect(409);
    await a.post({quantity:"3",operation:"ISSUE",expectedVersion:1,reference:"TOO-MUCH"}).expect(409);
    await a.post({quantity:"2",operation:"ISSUE",expectedVersion:1,reference:"EXACT"}).expect(201);
    await verify("3","0");
    config.paused.add(a.tenantId);
    await hold(a,a.add()).expect(503);
    await verify("3","0");
    await release(a,next.id).expect(200);
    config.paused.clear();
    const failed=(await hold(a,a.add()).expect(201)).body.reservation;
    const payment=bind(a,failed);
    delete payment.allocationLineId;
    const outcome=await dbPort.transaction(tx=>service.paymentFailed(tx,config.caller,payment,randomUUID()));
    assert.equal(outcome.reservation.state,"RELEASED");
    const race=(await hold(a,a.add()).expect(201)).body.reservation;
    const results=await Promise.all([release(a,race.id).then(r=>r.status),
      dbPort.transaction(tx=>service.consume(tx,config.caller,bind(a,race),randomUUID())).then(()=>200,e=>e.status)]);
    assert.deepEqual(results.sort(),[200,409]);
    assert.equal((await db.query("SELECT count(*) FROM reservation_commands WHERE reservation_id=$1",[race.id])).rows[0].count,"2");
    assert.equal((await a.send("get",path+"/"+row.id).expect(200)).body.state,"CONSUMED");
    await assert.rejects(db.query("UPDATE reservations SET state='ACTIVE' WHERE id=$1",[row.id]));
    await assert.rejects(db.query("DELETE FROM reservation_commands"));
  });
});
