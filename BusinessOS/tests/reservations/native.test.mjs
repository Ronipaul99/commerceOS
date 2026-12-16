import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {origin,setup,seed,hold,release,path} from "./fixture.mjs";

test("RES06-02 two staff contend for one piece, one effect and one cancellation",{timeout:200000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config);
    await a.post({variantId:a.second,quantity:"1"}).expect(201);
    const staff=[await a.staff(),await a.staff()];
    const lines=staff.map(m=>a.add([m],{variantId:a.second}));
    await hold(staff[0],lines[0],"0.5").expect(422);
    await hold(staff[0],lines[0],"2").expect(422);
    const result=await Promise.all(staff.map((m,i)=>hold(m,lines[i])));
    assert.deepEqual(result.map(r=>r.status).sort(),[201,409],JSON.stringify(result.map(r=>r.body)));
    const win=result.findIndex(r=>r.status===201),lose=1-win;
    assert.equal(result[lose].body.code,"INSUFFICIENT_STOCK");
    const {reservation,availability}=result[win].body;
    assert.deepEqual([availability.onHand,availability.reserved,availability.available],["1","1","0"]);
    await staff[lose].send("get",path+"/"+reservation.id).expect(404);
    await release(staff[lose],reservation.id).expect(404);
    for(const sql of ["reservations","stock_movements","reservation_commands","audit_logs WHERE action='STOCK_RESERVED'",
      "outbox_events WHERE event_type='inventory.reserved'"])
      assert.equal((await fixture.db.query("SELECT count(*) FROM "+sql)).rows[0].count,"1");
    const key=randomUUID();
    const released=(await release(staff[win],reservation.id,key).expect(200)).body;
    assert.equal(released.availability.available,"1");
    assert.deepEqual((await release(staff[win],reservation.id,key).expect(200)).body,released);
    await release(staff[win],reservation.id).expect(409);
    await hold(staff[win],lines[win]).expect(409);
    assert.equal((await fixture.db.query("SELECT count(*) FROM reservation_commands")).rows[0].count,"2");
  });
});
