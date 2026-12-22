import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {performance} from "node:perf_hooks";
import {setTimeout} from "node:timers/promises";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {withImportWorker} from "../imports/fixtures.mjs";
import {seed,release} from "../reservations/fixture.mjs";
import {parseBooking} from "../../apps/api/dist/social-bookings/service.js";
import {BookingVerification,startBookingVerification} from "../../apps/api/dist/social-bookings/verification.js";
import {Reservations} from "../../apps/api/dist/inventory/reservations.js";
import {ReservationExpiry} from "../../apps/api/dist/inventory/reservation-expiry.js";
import {options,prepare,origin} from "./fixture.mjs";

test("SB1 no authority from input and exact INR precision",()=>{
  const priceProof="a".repeat(43);
  for(const amountMinor of [1,"-1","0","001","1.1","9223372036854775808"])
    assert.throws(()=>parseBooking("REQUEST",{amountMinor,priceProof}));
  for(const extra of [{tenantId:randomUUID()},{paid:true},{allocationLineId:randomUUID()},{assigneeId:randomUUID()}])
    assert.throws(()=>parseBooking("CONVERT",{confirmed:true,priceProof,...extra}));
  assert.throws(()=>parseBooking("CANCEL",{confirmed:false}));
});

test("SB1,3–6,8 booking, request, attribution, recovery and allocation",{timeout:360000},async t=>{
  const config=options();
  await withWorkspaceFixture({origin,...config},async f=>{
    const {db,app}=f;
    const {a,start,sale,create,staff,reservationId}=await prepare(f,config);
    const b=await seed(f,config,"Tenant B");
    const base="social-bookings",list=base+"?branchId="+start.branchId;
    const path=target=>base+"/"+target;
    const read=async target=>(await a.send("get",path(target)).expect(200)).body;
    const post=(target,verb,input,version=1,key)=>a.send("post",path(target)+"/"+verb,input,version,key);
    const getNew=async()=>{const session=await create();return (await session.hold().expect(201)).body.reservationId;};
    const count=async(sql,args=[])=>(await db.query(sql,args)).rowCount;
    await b.send("get",list).expect(404);
    await b.send("get",path(reservationId)).expect(404);
    await staff.send("get",path(reservationId)).expect(403);
    config.blocked.add(start.branchId);await a.send("get",path(reservationId)).expect(404);config.blocked.clear();
    const original=f.identity.limit;
    f.identity.limit=function(scope,...args){
      return scope.startsWith("social-holds:")?false:original.call(this,scope,...args);
    };
    try{await post(reservationId,"cancel",{confirmed:true}).expect(429);}finally{f.identity.limit=original;}
    const source=(await db.query("SELECT source_id FROM reservations WHERE id=$1",[reservationId])).rows[0].source_id;
    await assert.rejects(f.dbPort.transaction(tx=>app.get(Reservations).consume(tx,config.caller,{
      ...a.position,variantId:a.second,tenantId:a.tenantId,sourceId:source,quantity:"1",reservationId,
      expectedVersion:1,allocationLineId:randomUUID()},randomUUID())),e=>e.status===404);
    const first=await read(reservationId);
    assert.deepEqual([first.sku,first.assigneeId,first.onHand,first.reserved,first.available],["BOWL-L",staff.id,"1","1","0"]);
    assert.equal(first.canConvert,true,JSON.stringify(first));
    const priceProof=first.price.priceProof,confirm={confirmed:true},convert={...confirm,priceProof},payment={priceProof,amountMinor:"100"};
    await post(reservationId,"convert",convert).set("X-CSRF-Token","bad").expect(403);
    await post(reservationId,"convert",convert).unset("Idempotency-Key").expect(400);
    await post(reservationId,"convert",{...convert,paid:true}).expect(400);
    await post(reservationId,"payment-request",{...payment,amountMinor:"99999"}).expect(422);
    await post(reservationId,"convert",{...convert,priceProof:"a".repeat(43)}).expect(409);
    config.bookingPolicy.destination=()=>false;
    assert.equal((await read(reservationId)).canConvert,false);
    await post(reservationId,"convert",convert).expect(503);
    config.bookingPolicy.destination=()=>true;
    const requestKey=randomUUID();
    const request=()=>post(reservationId,"payment-request",payment,1,requestKey);
    const {body:receipt}=await request().expect(201);
    assert.equal(receipt.state,"ACTIVE");
    assert.equal(receipt.request.amountMinor,"100");
    await request().expect(201,receipt);
    await post(reservationId,"payment-request",{...payment,amountMinor:"200"},1,requestKey).expect(409);
    await post(reservationId,"payment-request",payment,2).expect(409);
    await post(reservationId,"convert",convert,1).expect(409);
    assert.equal((await read(reservationId)).expiresAt,first.expiresAt);
    await post(reservationId,"cancel",confirm,2).expect(200);
    await post(reservationId,"convert",convert,2).expect(409);
    await request().expect(201,receipt);
    assert.equal((await read(reservationId)).available,"1");

    const direct=await getNew();
    await release(a,direct).expect(200);
    assert.equal((await read(direct)).state,"RELEASED");
    config.reservations.policy=()=>({version:2,ttlSeconds:1});
    const due=await getNew();
    await setTimeout(1100);
    const expiry=app.get(ReservationExpiry);
    const jobs=await expiry.claim(25),job=jobs.find(j=>j.job.startsWith(due));
    assert.ok(job);
    const late=await Promise.all([post(due,"convert",convert),expiry.process(job),post(due,"cancel",confirm),post(due,"payment-request",payment)]);
    assert.deepEqual([late[0].status,late[2].status,late[3].status],[409,409,409]);
    await expiry.process(job);
    assert.equal((await read(due)).state,"EXPIRED");
    assert.equal(await count("SELECT * FROM reservation_commands WHERE reservation_id=$1",[due]),2);

    config.reservations.policy=()=>({version:3,ttlSeconds:300});
    const pair=await Promise.all([create(),create()]);
    const race=await Promise.all(pair.map(s=>s.hold()));
    assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
    const winner=race.findIndex(r=>r.status===201),target=race[winner].body.reservationId;
    await a.send("post",pair[winner].path+"/close",confirm,3).expect(201);
    const listPage=(await a.send("get",list).expect(200)).body;
    assert.deepEqual(listPage.items.map(i=>i.id),[target]);
    await db.query("UPDATE role_assignments SET branch_id=$2 WHERE membership_id=$1",[staff.id,a.branches[1]]);
    assert.equal((await read(target)).assigneeId,staff.id);
    await staff.send("get",path(target)).expect(403);
    await db.query(`CREATE FUNCTION fail_booking() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'destination fault' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER fail_booking BEFORE INSERT ON social_booking_actions FOR EACH ROW EXECUTE FUNCTION fail_booking();`);
    await post(target,"convert",convert).expect(503);
    await db.query("DROP TRIGGER fail_booking ON social_booking_actions");
    assert.equal((await read(target)).state,"ACTIVE");
    const keys=Array.from({length:50},()=>randomUUID());
    const samples=[];
    const run=async(version,keys)=>Promise.all(keys.map(async k=>{
      const mark=performance.now();
      const response=await post(target,"convert",convert,version,k);
      samples.push(performance.now()-mark);
      return response;
    }));
    const limit=f.identity.limit;
    // Separate the lock test from the per-minute HTTP admission budget.
    f.identity.limit=function(key,budget,window){
      return limit.call(this,key,key.startsWith("social")?500:budget,window);
    };
    const plan=(await db.query(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT b.id FROM social_bookings b JOIN reservations r
      ON r.tenant_id=b.tenant_id AND r.id=b.id WHERE b.tenant_id=$1 AND b.branch_id=$2 AND
      CASE WHEN r.state='ACTIVE' AND r.expires_at<=clock_timestamp() THEN 'EXPIRED' ELSE r.state END='ACTIVE'
      ORDER BY r.expires_at,r.id LIMIT 21`,[a.tenantId,start.branchId])).rows[0]["QUERY PLAN"][0];
    t.diagnostic("Deadline join "+plan.Plan["Node Type"]+" "+plan["Execution Time"]+" ms");
    const started=performance.now();
    const convertKey=randomUUID();
    const [requestRace,one]=await Promise.all([post(target,"payment-request",payment),post(target,"convert",convert,1,convertKey)]);
    assert.deepEqual([requestRace.status,one.status].sort(),one.status===200?[200,409]:[201,409]);
    const version=requestRace.status===201?2:1;
    const results=await run(version,keys);
    const ok=results.filter(r=>r.status===200);
    assert.equal(ok.length,one.status===200?0:1);
    assert.ok(results.every(r=>[200,409].includes(r.status)),JSON.stringify(results.map(r=>r.status)));
    const retries=await run(version,keys);
    assert.deepEqual(retries.map(r=>r.status),results.map(r=>r.status));
    const elapsed=performance.now()-started;
    samples.sort((x,y)=>x-y);
    t.diagnostic(JSON.stringify({elapsed,requestsPerSecond:102000/elapsed,p50:samples[49],p95:samples[94],
      winners:ok.length,requestStatus:requestRace.status,convertStatus:one.status}));
    if(one.status===200)await post(target,"convert",convert,1,convertKey).expect(200,one.body);
    const end=await read(target);
    assert.deepEqual([end.state,end.reserved,end.allocated,end.available,end.onHand,end.assigneeId],["CONSUMED","0","1","0","1",staff.id]);
    assert.ok(end.allocationLineId);
    await expiry.process({tenant:a.tenantId,job:target+":1:"+Date.parse(end.expiresAt),generation:1});
    await post(target,"cancel",confirm,end.version).expect(409);
    await post(target,"payment-request",payment,end.version).expect(409);
    assert.equal(await count("SELECT * FROM social_booking_actions WHERE action='CONVERT'"),1);
    assert.equal(await count("SELECT * FROM stock_movements WHERE tenant_id=$1",[a.tenantId]),1);
    assert.equal(await count("SELECT * FROM reservations WHERE state='CONSUMED'"),1);
    assert.equal((await a.send("get",pair[winner].path).expect(200)).body.report.consumed,1);
    await assert.rejects(db.query("UPDATE social_booking_actions SET action='CANCEL'"),{code:"23514"});
    assert.equal((await a.send("get",sale.path).expect(200)).body.report.released,1);
    const events=await db.query("SELECT payload FROM outbox_events WHERE consumer='booking-verification'");
    assert.doesNotMatch(JSON.stringify(events.rows),/actor|amount|name|price|customer|staff/i);
    assert.equal(events.rowCount,requestRace.status===201?8:7);
    const verifier=app.get(BookingVerification);
    const verified=()=>count("SELECT * FROM inbox_dedupes WHERE consumer='booking-verification'");
    const [lost]=await verifier.claim(1);
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[lost.job]);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startBookingVerification(verifier,connection,"book-"+randomUUID(),randomBytes(32));
      try{for(let i=0;i<200 && await verified()<events.rowCount;i++)await setTimeout(100);}finally{await stop();}
    });
    await verifier.process(lost);
    assert.equal(await verified(),events.rowCount);
  });
});
