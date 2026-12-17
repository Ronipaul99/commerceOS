import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {origin,setup,seed,root} from "./fixture.mjs";
import {performance} from "node:perf_hooks";
import {hold} from "../reservations/fixture.mjs";
import {api} from "../inventory/fixture.mjs";
import {createSyntheticWorkspaceApi} from "../../apps/api/dist/workspaces/synthetic.js";
test("ADJ07-05 independent queues race 50 decisions and 50 retries",{timeout:240000},async t=>{
 const config=setup();
 await withWorkspaceFixture({origin,...config},async fixture=>{
   const a=await seed(fixture,config),b=await seed(fixture,config,"Tenant B");
   await a.post({quantity:"1"}).expect(201);
   const id=(await a.submit(await a.damage()).expect(201)).body.requestId;
   const tag=(await a.detail(id).expect(200)).headers.etag;
   const second=await createSyntheticWorkspaceApi({
      origin,keys:fixture.identity.keys,throttle:async()=>true,database:fixture.dbPort,
      google:{origin:"https://identity.example.test",start:()=>{throw new Error("fixture");},exchange:async()=>undefined},
      passkeys:{register:async()=>undefined,verify:async()=>undefined},
    },[],config.branchPolicy,config.rolePolicy,undefined,undefined,undefined,undefined,config.auditPolicy,
    undefined,config.catalogPolicy,config.productPolicy,undefined,config.pricing,config.inventory);
   try{
     await second.app.listen(0,"127.0.0.1");
     const actors=[a.reviewer,api(second.app,origin,a.manager)];
     const keys=Array.from({length:50},()=>randomUUID());
     const start=performance.now();
     const go=(key,i)=>a.decide(id,tag,"approve",{version:1},key,actors[i%2]);
     const [results,other]=await Promise.all([Promise.all(keys.map(async(key,i)=>{
       const r=await go(key,i);return {ms:performance.now()-start,status:r.status,body:r.body};
     })),b.read()]);
     assert.equal(other.status,200);
     const times=results.map(r=>r.ms).sort((x,y)=>x-y);
     t.diagnostic(JSON.stringify({p50:times[24],p95:times[47],elapsed:performance.now()-start,
       outcomes:results.reduce((s,r)=>({...s,[r.status]:(s[r.status]??0)+1}),{})}));
     assert.equal(results.filter(r=>r.status===200).length,1);
     assert.equal(results.filter(r=>r.status===409).length,49);
     const winner=results.findIndex(r=>r.status===200);
     const retries=await Promise.all(keys.map((_,i)=>go(keys[winner],i)));
     for(const r of retries){assert.equal(r.status,200);assert.deepEqual(r.body,results[winner].body);}
     assert.equal((await a.list("adjustment-journal")).body.items.length,1);
     assert.equal((await a.list("quarantine")).body.items[0].remaining,"1");
     assert.equal((await a.reviewer("get",root)).body.items.length,1);
     const inbound=(await a.submit(await a.inspect()).expect(201)).body.requestId;
     const etag=(await a.detail(inbound)).headers.etag;
     const race=await Promise.all([a.decide(inbound,etag),a.decide(inbound,etag,"reject",{version:1,reasonCode:"INVALID_SOURCE"},undefined,actors[1])]);
     assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
     await b.post({quantity:"1"}).expect(201);
     const collision=await Promise.all([b.submit(await b.damage()),hold(b,b.add()),b.post({
       operation:"ISSUE",quantity:"1",reference:"ISSUE",expectedVersion:1})]);
     assert.deepEqual(collision.map(r=>r.status).sort(),[201,409,409]);
     assert.equal((await b.read()).body.items[0].available,"0");
   }finally{await second.app.close();}
 });
});
