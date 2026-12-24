import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { api } from "../inventory/fixture.mjs";
import { hold,release } from "../reservations/fixture.mjs";
import { createSyntheticWorkspaceApi } from "../../apps/api/dist/workspaces/synthetic.js";
import { origin,setup,seed,ready } from "./fixture.mjs";

test("CNT08-03 old stock version, protected commitments and parallel approval",{timeout:240000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config,"Tenant A"), b=await seed(fixture,config,"Tenant B");
    await a.post({quantity:"10"}).expect(201);
    const {id,version}=await ready(a,"7");
    const before=await a.detail(id,a.review).expect(200);
    await a.post({operation:"ISSUE",quantity:"2",reference:"SALE-1",expectedVersion:1}).expect(201);
    assert.equal((await a.approve(id,version,before.headers.etag).expect(409)).body.code,"STOCK_CHANGED");
    await a.post({quantity:"2",reference:"RECEIVED-AFTER-SALE",expectedVersion:2}).expect(201);
    const stale=await a.detail(id,a.review).expect(200);
    assert.equal(stale.body.review.rows[0].changed,true);
    assert.equal(stale.body.review.rows[0].onHand,stale.body.review.rows[0].expected);
    await a.approve(id,version,stale.headers.etag).expect(409);
    const rec=await a.change(id,"recount",{expectedVersion:version,reason:"STOCK_CHANGED"},a.review).expect(200);
    const second=(await a.detail(id).expect(200)).body.lines[0];
    assert.equal(second.quantity,null);
    await a.save(id,second.id,{expectedVersion:rec.body.version,quantity:"6"}).expect(200);
    const candidate=(await a.change(id,"submit",{expectedVersion:rec.body.version+1}).expect(200)).body;
    const reservation=await hold(a,a.add(),"8").expect(201);
    const holdReview=await a.detail(id,a.review).expect(200);
    assert.equal(holdReview.body.review.rows[0].commitmentBlocked,true);
    assert.equal((await a.approve(id,candidate.version,holdReview.headers.etag).expect(409)).body.code,"INSUFFICIENT_STOCK");
    await release(a,reservation.body.reservation.id).expect(200);
    const final=await a.detail(id,a.review).expect(200);
    assert.equal(final.body.review.rows[0].available,"10");
    const other=await createSyntheticWorkspaceApi({
      origin,keys:fixture.identity.keys,throttle:async()=>true,database:fixture.dbPort,
      google:{origin:"https://identity.example.test",start:()=>{throw new Error("fixture");},exchange:async()=>undefined},
      passkeys:{register:async()=>undefined,verify:async()=>undefined}
    },[],config.branchPolicy,config.rolePolicy,undefined,undefined,undefined,undefined,config.auditPolicy,
      undefined,config.catalogPolicy,config.productPolicy,undefined,config.pricing,config.inventory);
    try{
      await other.app.listen(0,"127.0.0.1");
      const clients=[a.review,api(other.app,origin,a.manager)];
      const keys=Array.from({length:50},()=>randomUUID()), start=performance.now();
      const call=(i,key)=>a.approve(id,candidate.version,final.headers.etag,key,clients[i%2]);
      const [results,otherTenant]=await Promise.all([Promise.all(keys.map(async(key,i)=>{
        const response=await call(i,key);
        return {status:response.status,body:response.body,ms:performance.now()-start};
      })),b.read()]);
      assert.equal(otherTenant.status,200);
      const winner=results.findIndex(r=>r.status===200);
      const timings=results.map(r=>r.ms).sort((x,y)=>x-y);
      const outcomes=results.reduce((totals,r)=>({...totals,[r.status]:(totals[r.status]??0)+1}),{});
      t.diagnostic(JSON.stringify({outcomes,p50:timings[24],p95:timings[47],total:timings[49]}));
      assert.deepEqual(outcomes,{"200":1,"409":49});
      const retries=await Promise.all(keys.map((_,i)=>call(i,keys[winner])));
      for(const retry of retries){assert.equal(retry.status,200);assert.deepEqual(retry.body,results[winner].body);}
      assert.equal((await a.read().expect(200)).body.items[0].onHand,"6");
      assert.equal((await fixture.db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'COUNT/%'")).rows[0].count,"1");
    }finally{await other.app.close();}
  });
});
