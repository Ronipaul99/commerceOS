import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { api } from "../inventory/fixture.mjs";
import { hold } from "../reservations/fixture.mjs";
import { createSyntheticWorkspaceApi } from "../../apps/api/dist/workspaces/synthetic.js";
import { origin,setup,seed } from "./fixture.mjs";

test("TR09-03 competing final receipts across two API instances",{timeout:240000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config),b=await seed(fixture,config,"Tenant A");
    await a.post({quantity:"1"}).expect(201);
    const id=await a.prepare("1","approve");

    const other=await createSyntheticWorkspaceApi({
      origin,keys:fixture.identity.keys,throttle:async()=>true,database:fixture.dbPort,
      google:{origin:"https://identity.example.test",start:()=>{throw new Error("fixture");},exchange:async()=>undefined},
      passkeys:{register:async()=>undefined,verify:async()=>undefined}
    },[],config.branchPolicy,config.rolePolicy,undefined,undefined,undefined,undefined,config.auditPolicy,
      undefined,config.catalogPolicy,config.productPolicy,undefined,config.pricing,config.inventory);
    try{
      await other.app.listen(0,"127.0.0.1");
      const pick=await a.detail(id,a.picker.send).expect(200);
      const pickers=[a.picker.send,api(other.app,origin,a.picker.session)];
      const claims=await Promise.all(Array.from({length:50},(_,i)=>a.command(id,"pick",{expectedVersion:2},pick.headers.etag,randomUUID(),pickers[i%2])));
      assert.equal(claims.filter(x=>x.status===200).length,1);
      assert.equal(claims.filter(x=>x.status===409).length,49);
      await hold(a,a.add(),"1").expect(409);
      await a.act(id,"dispatch");
      await hold(a,a.add(),"1").expect(409);
      const final=await a.detail(id,a.receiver.send).expect(200);
      const body={expectedVersion:4,deliveryRef:"FINAL",reason:"COMPLETE",lines:[{lineId:final.body.lines[0].lineId,accepted:"1",damaged:"0"}]};
      const clients=[a.receiver.send,api(other.app,origin,a.receiver.session)];
      const keys=Array.from({length:50},()=>randomUUID()), start=performance.now();
      const call=(i,key)=>a.command(id,"receive",body,final.headers.etag,key,clients[i%2]);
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
      assert.equal((await a.read().expect(200)).body.items[0].onHand,"0");
      assert.equal((await fixture.db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'TRF/%' AND operation='RECEIPT'")).rows[0].count,"1");
    }finally{await other.app.close();}
  });
});
