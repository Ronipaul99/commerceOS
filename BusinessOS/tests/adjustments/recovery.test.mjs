import assert from "node:assert/strict";
import {Worker} from "node:worker_threads";
import {once} from "node:events";
import {URL} from "node:url";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {origin,setup,seed} from "./fixture.mjs";
import {randomBytes} from "node:crypto";
import {setTimeout} from "node:timers/promises";
import {withImportWorker} from "../imports/fixtures.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
import {AdjustmentVerification,startAdjustmentVerification} from "../../apps/api/dist/inventory/verification.js";
test("ADJ07-06 atomic rollback, lease loss and duplicate delivery",{timeout:200000},async()=>{
 const config=setup(),imports=commitFixture();
 await withWorkspaceFixture({origin,...config,...imports.options},async fixture=>{
   const {db,app}=fixture;
    const crash=async(claim,phase)=>{
      const worker=new Worker(new URL("./crash.mjs",import.meta.url),{
        workerData:{url:fixture.localDatabase.migrationUrl,claim,phase}});
      try {
        const [reported]=await once(worker,"message",{signal:globalThis.AbortSignal.timeout(25000)});
        assert.equal(reported,phase);
      } finally {await worker.terminate();}
    };
   const a=await seed(fixture,config);
   await a.post({quantity:"2"}).expect(201);
   const id=(await a.submit(await a.damage()).expect(201)).body.requestId;
   const tag=(await a.detail(id)).headers.etag;
   const key=randomUUID();
   const attempt=()=>a.decide(id,tag,"approve",{version:1},key);
   await db.query("CREATE FUNCTION fail_adj() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$");
   for(const table of ["stock_movements","adjustment_entries","adjustment_commands","audit_logs","outbox_events"]){
     const where=table==="outbox_events"?" WHEN (NEW.consumer='adjustment-verification')":table==="audit_logs"?" WHEN (NEW.resource_kind='ADJUSTMENT')":"";
     await db.query("CREATE TRIGGER zz_fault AFTER INSERT ON "+table+" FOR EACH ROW"+where+" EXECUTE FUNCTION fail_adj()");
     await attempt().expect(500);
     await db.query("DROP TRIGGER zz_fault ON "+table);
     const row=(await a.positions()).body.items[0];
     assert.deepEqual([row.onHand,row.quarantined,row.pendingDamage],["2","0","1"]);
     assert.equal((await db.query("SELECT count(*) FROM adjustment_entries")).rows[0].count,"0");
   }
   await attempt().expect(200);
   const verifier=app.get(AdjustmentVerification);
   const [claim]=await verifier.claim(1);
   await verifier.process({...claim,tenant:randomUUID()});
   await verifier.process({...claim,generation:claim.generation+1});
   assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes")).rows[0].count,"0");
   await db.query("UPDATE outbox_events SET lease_until=now()+interval '1 minute' WHERE event_id=$1",[claim.job]);
   await crash(claim,"before");
   assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes")).rows[0].count,"0");
   const [second]=await verifier.claim(1);
   await db.query("UPDATE outbox_events SET lease_until=now()+interval '1 minute' WHERE event_id=$1",[second.job]);
   await crash(second,"after");
   await verifier.process(second);
   assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes")).rows[0].count,"1");
   await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[claim.job]);
   await withImportWorker(app,async(_,connection)=>{
     const stop=await startAdjustmentVerification(verifier,connection,"adj-"+randomUUID(),randomBytes(32));
     try{
       for(let i=0;i<100;i++){
         if((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='adjustment-verification'")).rows[0].count==="2")break;
         await setTimeout(100);
       }
     }finally{await stop();}
   });
   await verifier.process(claim);
   assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='adjustment-verification'")).rows[0].count,"2");
   assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"2");
   for(const sql of ["UPDATE adjustments SET version=3","DELETE FROM adjustment_commands","TRUNCATE adjustment_entries CASCADE",
     "UPDATE stock_balances SET on_hand=9","INSERT INTO stock_balances SELECT * FROM stock_balances","DELETE FROM stock_balances","TRUNCATE stock_balances CASCADE"])
     await assert.rejects(db.query(sql));
 });
});
