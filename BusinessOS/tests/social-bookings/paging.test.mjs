import {test} from "node:test";
import assert from "node:assert/strict";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {options,prepare,origin} from "./fixture.mjs";

test("SB1/8 missing tax treatment, policy gates and signed deadline pages",{timeout:260000},async()=>{
  const config=options();
  delete config.pricing.tax;
  await withWorkspaceFixture({origin,...config},async f=>{
    const {a,start,reservationId,create}=await prepare(f,config);
    const path="social-bookings",list=path+"?branchId="+start.branchId;
    config.bookingPolicy.enabled=()=>false;
    await a.send("get",list).expect(404);
    config.bookingPolicy.enabled=()=>true;
    const {body:detail}=await a.send("get",path+"/"+reservationId).expect(200);
    assert.equal(detail.price,null);
    assert.equal(detail.reason,"PRICE_UNAVAILABLE");
    assert.equal(detail.canConvert,false);
    assert.equal(detail.canRequest,false);
    assert.equal(detail.canCancel,true);
    await a.send("post",path+"/"+reservationId+"/convert",{confirmed:true,priceProof:"a".repeat(43)},1).expect(409);
    const ids=[];
    for(let i=0;i<21;i++){
      const target=i===0?reservationId:(await (await create()).hold().expect(201)).body.reservationId;
      ids.push(target);
      await a.send("post",path+"/"+target+"/cancel",{confirmed:true},1).expect(200);
    }
    const {body:first}=await a.send("get",list+"&state=RELEASED").expect(200);
    assert.equal(first.items.length,20);
    assert.ok(first.nextCursor);
    const {body:second}=await a.send("get",list+"&state=RELEASED&cursor="+first.nextCursor).expect(200);
    assert.equal(second.nextCursor,null);
    assert.deepEqual([...first.items,...second.items].map(row=>row.id),ids);
    await a.send("get",list+"&cursor="+first.nextCursor).expect(400);
    await a.send("get",list+"&state=RELEASED&cursor="+first.nextCursor+"x").expect(400);
    const {body:single}=await a.send("get",list+"&state=RELEASED&sessionId="+detail.sessionId).expect(200);
    assert.deepEqual(single.items.map(row=>row.id),[reservationId]);
    await assert.rejects(f.db.query("UPDATE social_bookings SET source_event_id=$1 WHERE id=$2",[detail.sessionId,reservationId]),{code:"23514"});
    assert.equal((await f.db.query("SELECT * FROM stock_movements")).rowCount,1);
  });
});
