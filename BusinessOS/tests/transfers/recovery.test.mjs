import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes,randomUUID } from "node:crypto";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { URL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { withImportWorker } from "../imports/fixtures.mjs";
import { commitFixture } from "../import-commit/fixtures.mjs";
import { TransferVerification,startTransferVerification } from "../../apps/api/dist/inventory/verification.js";
import { setup,seed,origin } from "./fixture.mjs";

test("TR09-05 two movement rollback, guarded stock writes and Redis redelivery",{timeout:210000},async()=>{
  const config=setup(), imports=commitFixture();
  await withWorkspaceFixture({origin,...config,...imports.options},async fixture=>{
    const {db,app}=fixture, a=await seed(fixture,config);
    // A second measured SKU exercises two movements under one matching approval unit.
    await db.query("UPDATE catalog_variants SET one_piece=false WHERE tenant_id=$1 AND id=$2",[a.tenantId,a.second]);
    config.units.set(a.tenantId+a.second,{unit:"KG",scale:3});
    await a.post({quantity:"10"}).expect(201);
    await a.post({variantId:a.second,quantity:"10",reference:"SECOND"}).expect(201);
    const id=await a.prepare("1","pick",{lines:[a.id,a.second].map(variantId=>({variantId,quantity:"1"}))});
    const {headers}=await a.detail(id,a.picker.send).expect(200);
    const key=randomUUID();
    const dispatch=()=>a.command(id,"dispatch",{expectedVersion:3},headers.etag,key);
    const second=[a.id,a.second].sort()[1];
    await db.query(`CREATE FUNCTION transfer_fixture_fault() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'injected transfer fault'; END $$`);
    for(const [table,when] of [
      ["stock_movements","NEW.variant_id='"+second+"' AND NEW.reference LIKE 'TRF/%'"],
      ["transfer_commands","NEW.action='DISPATCH'"],
      ["audit_logs","NEW.action='TRANSFER_DISPATCH'"],
      ["outbox_events","NEW.event_type='inventory.transfer_dispatched'"],
    ]){
      await db.query("CREATE TRIGGER transfer_fault AFTER INSERT ON "+table+" FOR EACH ROW WHEN ("+when+") EXECUTE FUNCTION transfer_fixture_fault()");
      await dispatch().expect(500);
      await db.query("DROP TRIGGER transfer_fault ON "+table);
      assert.equal((await db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'TRF/%'")).rows[0].count,"0");
      assert.equal((await a.detail(id)).body.state,"PICKED");
    }
    await dispatch().expect(200);
    assert.equal((await db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'TRF/%'")).rows[0].count,"2");
    for(const sql of ["UPDATE stock_balances SET on_hand=24","DELETE FROM transfer_lines",
      "UPDATE transfer_commands SET receipt='{}'","UPDATE transfer_lines SET requested=1","DELETE FROM stock_transfers"])
      await assert.rejects(db.query(sql));
    const verifier=app.get(TransferVerification);
    const crash=async(claim,phase)=>{
      const worker=new Worker(new URL("./crash.mjs",import.meta.url),
        {workerData:{url:fixture.localDatabase.migrationUrl,claim,phase}});
      try{
        const [reported]=await once(worker,"message",{signal:globalThis.AbortSignal.timeout(20000)});
        assert.equal(reported,phase);
      }finally{await worker.terminate();}
    };
    const [aborted,done]=await verifier.claim(2);
    await db.query("UPDATE outbox_events SET lease_until=now()+interval '1 minute' WHERE consumer='transfer-verification' AND state='LEASED'");
    await verifier.process({...aborted,generation:aborted.generation+1});
    await crash(aborted,"before");
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='transfer-verification'")).rows[0].count,"0");
    await crash(done,"after");
    await verifier.process(done);
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='transfer-verification'")).rows[0].count,"1");
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[aborted.job]);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startTransferVerification(verifier,connection,"trf-"+randomUUID(),randomBytes(32));
      try{
        for(let i=0;i<100;i++){
          if((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='transfer-verification'")).rows[0].count==="4")break;
          await setTimeout(100);
        }
      }finally{await stop();}
    });
    await verifier.process(aborted);
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='transfer-verification'")).rows[0].count,"4");
    assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"4");
  });
});
