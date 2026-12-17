import assert from "node:assert/strict";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { origin,setup,seed,root } from "./fixture.mjs";
import { randomUUID } from "node:crypto";
import { Reservations } from "../../apps/api/dist/inventory/reservations.js";
import { hold,bind } from "../reservations/fixture.mjs";
test("TR09-02 request, pick, dispatch, partial, damaged, missing, completion and cancellation",{timeout:220000},async()=>{
 const config=setup();
 await withWorkspaceFixture({origin,...config},async f=>{
  const a=await seed(f,config);
  await a.post({quantity:"10"}).expect(201);
  await hold(a,a.add(),"2").expect(201);
  const held=(await hold(a,a.add()).expect(201)).body.reservation;
  await f.dbPort.transaction(tx=>f.app.get(Reservations).consume(tx,config.caller,bind(a,held),randomUUID()));
  assert.equal((await a.read()).body.items[0].available,"7");
  const id=await a.prepare("5","pick");
  const view=async()=> (await a.detail(id).expect(200)).body.lines[0];
  assert.equal((await view()).source.available,"2");
  await a.post({operation:"ISSUE",quantity:"4",reference:"SALE",expectedVersion:1}).expect(409);
  await a.act(id,"dispatch");
  const l=await view();
  assert.deepEqual([l.source.onHand,l.source.available,l.destination.available,l.outstanding],["5","2","0","5"]);
  await a.act(id,"cancel",{reason:"REQUEST_WITHDRAWN",returnedToShelf:false},409);
  const intake=(accepted,damaged,deliveryRef,reason,status)=>a.act(id,"receive",{deliveryRef,lines:[{lineId:l.lineId,accepted,damaged}],reason},status);
  await intake("-1","0","D1","PARTIAL_DELIVERY",422);
  await intake("6","0","D1","COMPLETE",409);
  await intake("3","0","D1","PARTIAL_DELIVERY");
  await intake("1","0","D1","PARTIAL_DELIVERY",409);
  assert.equal((await view()).outstanding,"2");
  assert.equal((await intake("1","1","D2","DAMAGED")).state,"EXCEPTION");
  assert.equal((await view()).destination.available,"4");
  await a.act(id,"resolve",{reason:"DAMAGE_SEGREGATED"});
  await intake("1","0","D3","COMPLETE",409);
  assert.equal((await a.send("get",root+"/"+id+"/history").expect(200)).body.items.length,7);
  assert.equal((await f.db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'TRF/%'")).rows[0].count,"3");
  const other=await a.prepare("1");
  const lineId=(await a.detail(other)).body.lines[0].lineId;
  await a.act(other,"exception",{reason:"MISSING",lines:[{lineId,quantity:"1"}]});
  await a.act(other,"resolve",{reason:"MISSING_RECOVERED"},409);
  await a.act(other,"receive",{reason:"COMPLETE",deliveryRef:"D3",lines:[{lineId,accepted:"1",damaged:"0"}]});
  await a.act(other,"resolve",{reason:"MISSING_RECOVERED"});
  const cancel=await a.prepare("1","pick");
  await a.act(cancel,"cancel",{reason:"PICK_ERROR",returnedToShelf:true});
  assert.equal((await view()).source.available,"1");
  for(const phase of ["request","approve"]){
    const doc=(await a.create("1").expect(201)).body.transferId;
    if(phase==="approve")await a.act(doc,"approve");
    await a.act(doc,"cancel",{reason:"REQUEST_WITHDRAWN",returnedToShelf:false});
  }
  const race=await a.prepare("1","pick");
  const before=await a.detail(race,a.picker.send);
  const results=await Promise.all([
    a.command(race,"cancel",{expectedVersion:3,reason:"PICK_ERROR",returnedToShelf:true},before.headers.etag),
    a.command(race,"dispatch",{expectedVersion:3},before.headers.etag)
  ]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const raced=(await a.detail(race)).body;
  assert.equal(raced.lines[0].source.available,raced.state==="CANCELLED"?"1":"0");
  assert.equal(raced.lines[0].outstanding,raced.state==="CANCELLED"?"0":"1");
  if(raced.state==="CANCELLED")await a.act(race,"dispatch",{},409);
  else{
    await a.act(race,"receive",{reason:"DAMAGED",deliveryRef:"D4",lines:[{lineId:raced.lines[0].lineId,accepted:"0",damaged:"1"}]});
    await a.act(race,"resolve",{reason:"DAMAGE_SEGREGATED"});
  }
  await f.db.query("UPDATE role_assignments SET approval_unit_code='EA' WHERE membership_id=$1",[a.member]);
  const piece={variantId:a.second,quantity:"1"};
  await a.post({...piece,reference:"SINGLE"}).expect(201);
  const single=await a.prepare("1","dispatch",{lines:[piece]});
  await a.post({...piece,reference:"DUPLICATE",expectedVersion:2}).expect(409);
  const item=(await a.detail(single).expect(200)).body.lines[0];
  await a.act(single,"receive",{reason:"COMPLETE",deliveryRef:"EA1",lines:[{lineId:item.lineId,accepted:"1",damaged:"0"}]});
  const placed=(await a.detail(single).expect(200)).body.lines[0];
  assert.equal(placed.destination.available,"1");
  assert.equal(placed.source.available,"0");
  await a.post({...piece,reference:"TRF/FAKE",expectedVersion:2}).expect(422);
  await assert.rejects(f.db.query("DELETE FROM transfer_entries"));
  await assert.rejects(f.db.query("INSERT INTO transfer_entries SELECT * FROM transfer_entries LIMIT 1"));

 });
});
