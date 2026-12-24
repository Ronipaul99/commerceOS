import assert from "node:assert/strict";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { setup,seed,origin } from "../goods-receipts/fixture.mjs";

test("PO-BC04-C an unlinked manual receipt pauses overlapping labels without guessing box identity", {timeout:210000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async f=>{
    const a=await seed(f,config);
    const base="purchase-orders";
    const item={variantId:a.draft.lines[0].variantId,quantity:"2.5"};
    const draft={...a.draft,cartons:[{lines:[item]},{lines:[item]}]};
    const {body:{id}}=await a.send("post",base+"/planned",draft).expect(201);
    const path=base+"/"+id;
    await a.send("post",path+"/approve",{},1).expect(201);
    const plan=async()=> (await a.send("get",path+"/plan").expect(200)).body;
    const before=await plan();
    assert.ok(before.cartons.every(b=>b.eligibility==="READY"));
    await a.receive({...a.delivery("SPLIT","1","1","0"),orderId:id}).expect(201);
    const after=await plan();
    assert.equal(after.lines[0].remaining,"9");
    assert.deepEqual(after.cartons.map(b=>b.eligibility),["RECONCILE","RECONCILE"]);
    const box=before.cartons[0],target=path+"/cartons/"+box.cartonId;
    await a.send("get",target+"/verify?code="+box.code).expect(409);
    await a.send("post",target+"/print",{reason:""},2).expect(409);
    assert.equal((await f.db.query("SELECT count(*)::int AS n FROM stock_movements")).rows[0].n,1);
  });
});
