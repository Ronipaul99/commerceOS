import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {performance} from "node:perf_hooks";
import {setTimeout} from "node:timers/promises";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {seedBrowserMember} from "../workspaces/browser-fixture.mjs";
import {withImportWorker} from "../imports/fixtures.mjs";
import {api} from "../inventory/fixture.mjs";
import {seed,release} from "../reservations/fixture.mjs";
import {options,origin,prepare} from "./fixture.mjs";
import {parse} from "../../apps/api/dist/social-sessions/model.js";
import {SocialVerification,startSocialVerification} from "../../apps/api/dist/social-sessions/verification.js";

test("LS1 manual metadata, closed fields and precision",()=>{
  const body={branchId:randomUUID(),reference:"Session",link:"",channel:"OTHER"};
  assert.equal(parse("START",body).reference,"Session");
  for(const patch of [{reference:" "},{hostId:randomUUID()},{tenantId:randomUUID()},{link:"javascript:void(0)"},
    {link:"https://example.test/?secret=x"},{channel:"BOT"},{send:true}])assert.throws(()=>parse("START",{...body,...patch}));
  const booking={queueVersion:2,customerId:randomUUID(),assigneeId:randomUUID(),quantity:"1",note:""};
  for(const patch of [{quantity:"0"},{quantity:"1.000000001"},{message:"hi"},{paid:true},{expiresAt:"now"}])
    assert.throws(()=>parse("HOLD",{...booking,...patch}));
  assert.throws(()=>parse("CLOSE",{confirmed:false}));
});

test("LS3 host race, isolation, attributable holds, immutable closure and recovery",{timeout:260000},async t=>{
  const config=options();
  await withWorkspaceFixture({origin,...config},async f=>{
    const {db,app}=f,{a,staff,start,queue,booking}=await prepare(f,config);
    const b=await seed(f,config,"Tenant B");
    const other=await f.session();
    await seedBrowserMember(f,a.tenantId,other,"OWNER");
    const send2=api(app,origin,other);
    const path="social-sessions",list=path+"?branchId="+start.branchId;
    const create=(send,body=start,key)=>send("post",path,body,undefined,key);
    await create(staff.send).expect(403);
    await b.send("get",list).expect(404);
    await create(a.send).set("X-CSRF-Token","bad").expect(403);
    await create(a.send).unset("Idempotency-Key").expect(400);
    await create(a.send,{...start,tenantId:b.tenantId}).expect(400);
    const key=randomUUID();
    const {body:session}=await create(a.send,start,key).expect(201);
    await create(a.send,start,key).expect(201,session);
    await create(a.send,{...start,reference:"other"},key).expect(409);
    const second=(await create(send2,{...start,reference:"Other host"}).expect(201)).body;
    const route=s=>path+"/"+s.id;
    const change=(send,s,verb,version,body,cmd)=>send("post",route(s)+"/"+verb,body,version,cmd);
    const add=(send,s,data=queue)=>change(send,s,"queue",1,data);
    await b.send("get",route(session)).expect(404);
    await add(send2,session).expect(403);
    await add(a.send,session,{...queue,assigneeId:b.membershipId}).expect(409);
    await add(a.send,session,{...queue,variantId:b.id}).expect(404);
    config.blocked.add(start.branchId);
    await a.send("get",route(session)).expect(404);
    config.blocked.clear();
    await add(a.send,session).expect(201);
    await add(send2,second).expect(201);
    const hosts=[[a.send,session],[send2,second]];
    const hold=(i,key,data=booking)=>change(...hosts[i],"bookings",2,data,key);
    const limit=f.identity.limit;
    const throttles=[];
    f.identity.limit=async function(scope,...args){
      if(scope.startsWith("social-holds:")){throttles.push([scope,...args]);return false;}
      return limit.call(this,scope,...args);
    };
    try{await hold(0).expect(429);}finally{f.identity.limit=limit;}
    assert.deepEqual(throttles,[["social-holds:"+a.tenantId,120,60]]);
    assert.equal((await db.query("SELECT * FROM reservations")).rowCount,0);
    await hold(0,undefined,{...booking,customerId:randomUUID()}).expect(404);
    await hold(0,undefined,{...booking,send:true}).expect(400);
    await db.query(`CREATE FUNCTION ls_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'fault' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER ls_fault BEFORE INSERT ON social_session_actions FOR EACH ROW EXECUTE FUNCTION ls_fault();`);
    await hold(0).expect(503);
    await db.query("DROP TRIGGER ls_fault ON social_session_actions");
    assert.equal((await db.query("SELECT * FROM reservations")).rowCount,0);
    const keys=[randomUUID(),randomUUID()];
    const race=await Promise.all(keys.map((k,i)=>hold(i,k)));
    assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
    const i=race.findIndex(r=>r.status===201),receipt=race[i].body;
    assert.equal(race[1-i].body.code,"INSUFFICIENT_STOCK");
    await hold(i,keys[i]).expect(201,receipt);
    await hold(i).expect(409);
    const [send,won]=hosts[i];
    const read=async()=>(await send("get",route(won)).expect(200)).body;
    const first=await read();
    assert.deepEqual([first.queue[0].onHand,first.queue[0].reserved,first.queue[0].available],["1","1","0"]);
    assert.equal(first.timeline[0].note,booking.note);
    assert.equal(first.timeline[0].expiresAt,receipt.expiresAt);
    assert.equal((await db.query("SELECT * FROM reservations")).rowCount,1);
    await change(send,won,"bookings",3,booking).expect(409);
    await change(send,won,"close",3,{confirmed:true}).expect(201);
    await change(send,won,"bookings",4,booking).expect(409);
    assert.equal((await read()).report.active,1);
    await release({send},receipt.reservationId).expect(200);
    const end=await read();
    assert.equal(end.report.released,1);
    assert.equal(end.queue[0].available,"1");
    config.reservations.policy=()=>({version:2,ttlSeconds:1});
    await hold(1-i).expect(201);
    await setTimeout(1100);
    const expired=(await a.send("get",route(hosts[1-i][1])).expect(200)).body;
    assert.equal(expired.report.expired,1);
    assert.equal(expired.timeline[0].state,"EXPIRED");
    assert.equal(expired.queue[0].available,"1");
    await db.query("UPDATE tenant_memberships SET status='SUSPENDED' WHERE id=$1",[staff.id]);
    assert.equal((await read()).timeline[0].assigneeId,staff.id);
    await change(...hosts[1-i],"bookings",3,booking).expect(409);
    await assert.rejects(db.query("DELETE FROM social_session_actions"),{code:"23514"});
    const startTime=performance.now();
    for(let n=0;n<20;n++)await create(a.send,{...start,reference:"Sample "+n}).expect(201);
    const page=(await a.send("get",list).expect(200)).body;
    assert.equal(page.items.length,20);
    assert.equal((await a.send("get",list+"&cursor="+page.nextCursor).expect(200)).body.items.length,2);
    t.diagnostic("20 sessions and two pages "+Math.round(performance.now()-startTime)+" ms");
    const plan=(await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM social_sessions WHERE tenant_id=$1 AND branch_id=$2 ORDER BY started_at DESC,id DESC LIMIT 21",[a.tenantId,start.branchId])).rows[0]["QUERY PLAN"][0];
    t.diagnostic(plan.Plan.Plans[0]["Node Type"]+" "+plan["Execution Time"]+" ms");
    const events=await db.query("SELECT payload FROM outbox_events WHERE consumer='social-verification'");
    assert.equal(events.rowCount,27);
    assert.doesNotMatch(JSON.stringify(events.rows),/Private|Shopper|customerId|link|note|assignee/);
    const verifier=app.get(SocialVerification),[job]=await verifier.claim(1);
    await verifier.process({...job,generation:job.generation+1});
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[job.job]);
    const count=async()=>Number((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='social-verification'")).rows[0].count);
    assert.equal(await count(),0);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startSocialVerification(verifier,connection,"social-"+randomUUID(),randomBytes(32));
      try{for(let i=0;i<220 && await count()<27;i++)await setTimeout(100);}finally{await stop();}
    });
    await verifier.process(job);assert.equal(await count(),27);
  });
});
