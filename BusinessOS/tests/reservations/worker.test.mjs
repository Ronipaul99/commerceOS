import assert from "node:assert/strict";
import {Worker} from "node:worker_threads";
import {once} from "node:events";
import {URL} from "node:url";
import {test} from "node:test";
import {randomBytes,randomUUID} from "node:crypto";
import {setTimeout} from "node:timers/promises";
import {Reservations} from "../../apps/api/dist/inventory/reservations.js";
import {ReservationExpiry,startExpiry} from "../../apps/api/dist/inventory/reservation-expiry.js";
import {ReservationVerification,startReservationVerification} from "../../apps/api/dist/inventory/verification.js";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {withImportWorker} from "../imports/fixtures.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
import {origin,setup,seed,hold,release,path,bind} from "./fixture.mjs";

test("RES06-05 expiry vs consumption, broker loss, worker crash and inbox redelivery",{timeout:240000},async t=>{
  const config=setup(), imports=commitFixture();
  await withWorkspaceFixture({origin,...config,...imports.options},async fixture=>{
    const {app,db,dbPort}=fixture;
    const crash=async(claim,phase)=>{
      const worker=new Worker(new URL("./crash.mjs",import.meta.url),{
        workerData:{url:fixture.localDatabase.migrationUrl,claim,phase,key:config.inventory.key}});
      try {
        const [reported]=await once(worker,"message",{signal:globalThis.AbortSignal.timeout(12000)});
        assert.equal(reported,phase);
      } finally {await worker.terminate();}
    };
    const expiry=app.get(ReservationExpiry), verify=app.get(ReservationVerification), service=app.get(Reservations);
    const a=await seed(fixture,config);
    await a.post({quantity:"5"}).expect(201);
    const staff=await a.staff(), source=a.add([staff]);
    await db.query("CREATE FUNCTION fail_res() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$");
    for(const table of ["reservation_commands","audit_logs","outbox_events"]){
      await db.query("CREATE TRIGGER zz_fault AFTER INSERT ON "+table+" FOR EACH ROW EXECUTE FUNCTION fail_res()");
      await hold(staff,source).expect(500);
      await db.query("DROP TRIGGER zz_fault ON "+table);
      assert.equal((await db.query("SELECT count(*) FROM reservations")).rows[0].count,"0");
    }
    config.reservations.policy=()=>({ttlSeconds:1,version:2});
    const due=(await hold(staff,source).expect(201)).body.reservation;
    const race=(await hold(a,a.add()).expect(201)).body.reservation;
    const late=(await hold(a,a.add()).expect(201)).body.reservation;
    const exhausted=(await hold(a,a.add()).expect(201)).body.reservation;
    await db.query("UPDATE tenant_memberships SET status='SUSPENDED' WHERE id=$1",[staff.id]);
    await db.query("SELECT pg_sleep(greatest(0,extract(epoch FROM (max(expires_at)-clock_timestamp())))) FROM reservations");
    const pending=(await a.send("get",path+"/"+due.id).expect(200)).body;
    assert.equal(pending.state,"EXPIRED");assert.equal(pending.expiryPending,true);
    assert.equal((await a.read()).body.items[0].available,"5");
    const claims=await expiry.claim(25);
    const get=id=>claims.find(c=>c.job.startsWith(id));
    assert.equal(claims.length,4);
    const original=get(due.id);
    await expiry.process({...original,tenant:randomUUID()});
    await expiry.process({...original,generation:2});
    await expiry.process({...original,job:original.job+"0"});
    assert.equal((await db.query("SELECT count(*) FROM reservations WHERE state='ACTIVE'")).rows[0].count,"4");
    const [won]=await Promise.all([dbPort.transaction(tx=>service.consume(tx,config.caller,bind(a,race),randomUUID()))
      .then(result=>result.expired,error=>error.status===409),expiry.process(get(race.id))]);
    assert.equal(won,true);
    assert.equal((await release(a,late.id).expect(409)).body.code,"RESERVATION_EXPIRED");
    await expiry.process(get(late.id));
    await db.query("UPDATE reservations SET expiry_attempts=5,next_attempt_at=now() WHERE id=$1",[exhausted.id]);
    await expiry.expire();
    await expiry.process(get(exhausted.id));
    assert.ok((await db.query("SELECT exhausted_at FROM reservations WHERE id=$1",[exhausted.id])).rows[0].exhausted_at);
    await assert.rejects(expiry.retry({},a.tenantId,exhausted.id,1),e=>e.status===403);
    const reviewer=Symbol("scoped operator");
    config.reservations.recoveryOperator=async(_tx,caller,tenant,id)=>
      caller===reviewer && tenant===a.tenantId && id===exhausted.id ?
        {tenantId:tenant,userId:a.session.userId,membershipId:a.membershipId}:undefined;
    assert.ok(await expiry.retry(reviewer,a.tenantId,exhausted.id,1));
    assert.equal(await expiry.retry(reviewer,a.tenantId,exhausted.id,1),false);
    await expiry.process(get(exhausted.id));
    assert.equal((await db.query("SELECT count(*) FROM audit_logs WHERE action='HOLD_EXPIRY_RETRIED'")).rows[0].count,"1");
    // Simulate lost enqueue and a stopped worker. The broker has no copy of the due reference.
    await db.query("UPDATE reservations SET next_attempt_at=now() WHERE id=$1",[due.id]);
    const batch=await expiry.claim(2);
    const replacement=batch.find(c=>c.job===original.job);
    const recovered=batch.find(c=>c.job!==original.job);
    await crash(recovered,"after");
    await expiry.process(recovered);
    await crash(replacement,"before");
    assert.equal((await db.query("SELECT state FROM reservations WHERE id=$1",[due.id])).rows[0].state,"ACTIVE");
    assert.equal(replacement.generation,2);
    await expiry.process(original);
    assert.equal((await a.send("get",path+"/"+due.id)).body.expiryPending,true);
    await db.query("UPDATE reservations SET next_attempt_at=now() WHERE id=$1",[due.id]);
    await withImportWorker(app,async (_,connection)=>{
      const stop=await startExpiry(expiry,connection,"exp-"+randomUUID(),randomBytes(32));
      const end=await startReservationVerification(verify,connection,"verify-"+randomUUID(),randomBytes(32));
      try{
        for(let i=0;i<120;i++){
          if((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='reservation-verification'")).rows[0].count==="8")break;
          await setTimeout(100);
        }
      } finally {await stop();await end();}
    });
    await expiry.process({...original,generation:3});
    for(const table of ["reservations WHERE state='EXPIRED'","audit_logs WHERE action='HOLD_EXPIRED'",
      "outbox_events WHERE event_type='inventory.reservation_expired' AND state='COMPLETED'"])
      assert.equal((await db.query("SELECT count(*) FROM "+table)).rows[0].count,"4",table);
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='reservation-verification'")).rows[0].count,"8");
    assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"1");
    t.diagnostic("Four due references, one quarantined then recovered, four expiry facts, eight verified effects.");
  });
});
