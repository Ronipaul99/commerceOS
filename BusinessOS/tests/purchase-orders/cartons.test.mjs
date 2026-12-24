import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { commitFixture } from "../import-commit/fixtures.mjs";
import { setup, seed, origin } from "./fixture.mjs";

test("PO-BC04-A/B/C mixed cartons, authorization, revision, reprint and zero stock impact", {timeout:240000}, async t => {
  await withWorkspaceFixture({origin,...commitFixture().options,...setup()},async f=>{
    const a=await seed(f), b=await seed(f,"Tenant B");
    const {call,owner,member,checker,variantId:small,tenant}=a;
    const large=randomUUID();
    await f.db.query(`INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes)
      SELECT tenant_id,$3,product_id,'LARGE','Large box','ACTIVE',false,attributes FROM catalog_variants WHERE tenant_id=$1 AND id=$2`,
      [tenant,small,large]);
    const line=(variantId,quantity)=>({variantId,quantity});
    const cartons=[{supplierRef:"0017",lines:[line(small,"10"),line(large,"4")]},
      {lines:[line(small,"2"),line(large,"4")]}];
    const draft={...a.draft,shippingMinor:"0",cartons,lines:[{...line(small,"12"),unitCostMinor:"10000",taxMinor:"0",taxNote:""},
      {...line(large,"8"),unitCostMinor:"12500",taxMinor:"0",taxNote:""}]};
    for (const bad of [[{lines:[]}],[{lines:[line(small,"0.5")]}],[{lines:[line(b.variantId,"1")]}],
      [{lines:[line(large,"1"),line(large,"1")]}],[...cartons,{lines:[line(small,"1")]}],
      [cartons[0],{...cartons[1],supplierRef:"0017"}]]) {
      await call(owner,"/planned",{...draft,cartons:bad}).expect(422);
    }
    const key=randomUUID();
    const created=await call(owner,"/planned",draft,undefined,key).expect(201);
    assert.deepEqual((await call(owner,"/planned",draft,undefined,key).expect(201)).body,created.body);
    await call(owner,"/planned",{...draft,cartons:[]},undefined,key).expect(409);
    await call(owner,"/planned",draft).expect(409);
    const path="/"+created.body.id;
    const detail=async (suffix="")=>(await call(owner,path+"/plan"+suffix).expect(200)).body;
    await call(owner,"",draft).expect(400);
    assert.equal((await call(owner,path).expect(200)).body.cartons,undefined);
    const first=await detail();
    assert.equal(first.totalMinor,"220000");
    const [one,two]=first.cartons;
    assert.notEqual(one.code,two.code);
    assert.match(one.code,/^AMB-[A-F0-9]{20}$/);
    assert.equal(one.supplierRef,"0017");
    const at=(box,action)=>path+"/cartons/"+box.cartonId+"/"+action;
    const print=at(one,"print");
    const check=(box,code=box.code)=>at(box,"verify")+"?code="+code;
    const body={reason:""};
    await call(owner,print,body,1).expect(409);
    await call(owner,path+"/approve",{},1).expect(403);
    await call(checker,path+"/approve",{},1).expect(201);
    assert.deepEqual((await detail()).cartons.map(c=>c.code),[one.code,two.code]);
    await call(member,check(one)).expect(403);
    await b.call(b.owner,check(one)).expect(404);
    await b.call(b.owner,print,body,2).expect(404);
    await call(owner,print,body,2).unset("X-CSRF-Token").expect(403);
    await call(owner,print,body,1).expect(409);
    await call(owner,check(one,two.code)).expect(404);
    await call(owner,check(one)+"&tenantId="+b.tenant).expect(400);
    assert.deepEqual((await call(owner,check(one)).expect(200)).body,{cartonId:one.cartonId,version:2});
    const printKey=randomUUID(),run=()=>call(owner,print,body,2,printKey);
    const results=await Promise.all([run().expect(201),run().expect(201)]);
    assert.deepEqual(results[0].body,results[1].body);
    await call(owner,print,{reason:"Different"},2,printKey).expect(409);
    await call(owner,print,body,2).expect(422);
    assert.equal((await call(owner,print,{reason:"Torn label"},2).expect(201)).body.code,one.code);
    assert.equal((await detail()).cartons[0].printCount,2);
    assert.equal((await f.db.query("SELECT * FROM po_carton_prints")).rows.length,2);
    const revised={...draft,reason:"Split changed",cartons:[{cartonId:one.cartonId,lines:[line(small,"9"),line(large,"4")]},
      {...cartons[1],cartonId:two.cartonId}]};
    const change=()=>call(owner,path+"/plan",revised,2);
    assert.deepEqual((await Promise.all([change(),change()])).map(r=>r.status).sort(),[201,409]);
    await call(owner,check(one)).expect(404);
    assert.equal((await detail("?version=2")).cartons[0].eligibility,"HISTORICAL");
    const changed=await detail();
    assert.notEqual(changed.cartons[0].code,one.code);
    assert.equal(changed.cartons[1].code,two.code);
    await call(checker,path+"/approve",{},3).expect(201);
    await call(owner,check(two)).expect(200);
    await call(owner,path+"/close",{reason:"Short",all:false,lines:[line(large,"1")]},4).expect(201);
    await call(owner,check(two)).expect(409);
    assert.ok((await detail()).cartons.every(c=>c.eligibility==="RECONCILE"));
    const boxes=Array.from({length:50},()=>({lines:[line(small,"1")]}));
    const begin=Date.now();
    const other="/"+(await call(owner,"/planned",{...draft,lines:[{...draft.lines[0],quantity:"50"}],cartons:boxes}).expect(201)).body.id;
    const bulk=(await call(owner,other+"/plan").expect(200)).body;
    assert.equal(new Set(bulk.cartons.map(c=>c.code)).size,50);
    t.diagnostic("Save and read 50 cartons "+(Date.now()-begin)+" ms");
    await call(checker,other+"/approve",{},1).expect(201);
    await call(owner,other+"/cancel",{reason:"Withdrawn"},2).expect(201);
    await call(owner,other+"/cartons/"+bulk.cartons[0].cartonId+"/verify?code="+bulk.cartons[0].code).expect(409);
    assert.equal((await f.db.query("SELECT * FROM purchase_orders")).rows.length,2);
    assert.equal((await f.db.query("SELECT * FROM stock_movements")).rows.length,0);
    assert.equal((await f.db.query("SELECT * FROM receipt_lines")).rows.length,0);
    await assert.rejects(f.db.query("DELETE FROM po_carton_lines"));
    await assert.rejects(f.db.query("DELETE FROM po_carton_prints"));
  });
});
