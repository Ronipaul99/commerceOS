import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {performance} from "node:perf_hooks";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {api} from "../inventory/fixture.mjs";
import {createSyntheticWorkspaceApi} from "../../apps/api/dist/workspaces/synthetic.js";
import {origin,setup,seed,hold} from "./fixture.mjs";

test("RES06-03 independent API queues, 50 intents then 50 lost-response retries",{timeout:240000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config), b=await seed(fixture,config,"Tenant B");
    const second=await createSyntheticWorkspaceApi({
      origin,keys:fixture.identity.keys,throttle:async()=>true,database:fixture.dbPort,
      google:{origin:"https://identity.example.test",start:()=>{throw new Error("fixture");},exchange:async()=>undefined},
      passkeys:{register:async()=>undefined,verify:async()=>undefined},
    },[],config.branchPolicy,config.rolePolicy,undefined,undefined,undefined,undefined,config.auditPolicy,
    undefined,config.catalogPolicy,config.productPolicy,undefined,config.pricing,config.inventory);
    try{
      await second.app.listen(0,"127.0.0.1");
      await a.post({variantId:a.second,quantity:"1"}).expect(201);
      const members=[await a.staff(),await a.staff()];
      const apps=[fixture.app,second.app];
      const actor=(i,m)=>({send:api(apps[i%2],origin,m.session)});
      const requests=Array.from({length:50},(_,i)=>{
        const member=members[i%2];
        return {member,key:randomUUID(),source:a.add([member],{variantId:a.second})};
      });
      const start=performance.now();
      const [results,other]=await Promise.all([Promise.all(requests.map(async ({member,key,source},i)=>{
        const response=await hold(actor(i,member),source,"1",key);
        return {status:response.status,code:response.body.code,ms:performance.now()-start,body:response.body};
      })),b.read()]);
      assert.equal(other.status,200);
      const elapsed=performance.now()-start;
      const times=results.map(r=>r.ms).sort((x,y)=>x-y);
      t.diagnostic(JSON.stringify({elapsed,requestsPerSecond:50000/elapsed,p50:times[24],p95:times[47],
        outcomes:results.reduce((s,r)=>({...s,[r.code??r.status]:(s[r.code??r.status]??0)+1}),{})}));
      assert.equal(results.filter(r=>r.status===201).length,1);
      assert.equal(results.filter(r=>r.status===409 && r.code==="INSUFFICIENT_STOCK").length,49);
      const win=results.findIndex(r=>r.status===201);
      const {member,source,key}=requests[win];
      const retries=await Promise.all(requests.map((_,i)=>hold(actor(i,member),source,"1",key)));
      for(const retry of retries) {assert.equal(retry.status,201);assert.deepEqual(retry.body,results[win].body);}
      assert.equal((await fixture.db.query("SELECT count(*) FROM reservations")).rows[0].count,"1");
      assert.equal((await fixture.db.query("SELECT count(*) FROM reservation_commands")).rows[0].count,"1");
      const x=a.add();
      await a.post({quantity:"1",reference:"BULK"}).expect(201);
      const race=await Promise.all([hold(a,x),a.post({operation:"ISSUE",quantity:"1",reference:"USE",expectedVersion:1})]);
      assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
      assert.equal((await a.read()).body.items[0].available,"0");
    }finally{await second.app.close();}
  });
});
