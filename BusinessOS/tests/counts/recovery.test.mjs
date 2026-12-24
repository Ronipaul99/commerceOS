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
import { CountVerification,startCountVerification } from "../../apps/api/dist/inventory/verification.js";
import { setup,seed,origin } from "./fixture.mjs";

test("CNT08-05 two movement rollback, guarded stock writes and Redis redelivery",{timeout:210000},async()=>{
  const config=setup(), imports=commitFixture();
  await withWorkspaceFixture({origin,...config,...imports.options},async fixture=>{
    const {db,app}=fixture, a=await seed(fixture,config);
    // A second measured SKU exercises two movements under one matching approval unit.
    await db.query("UPDATE catalog_variants SET one_piece=false WHERE tenant_id=$1 AND id=$2",[a.tenantId,a.second]);
    config.units.set(a.tenantId+a.second,{unit:"KG",scale:3});
    await a.post({quantity:"10"}).expect(201);
    await a.post({variantId:a.second,quantity:"10",reference:"SECOND"}).expect(201);
    const {countId:id}=(await a.create({mode:"FULL",variantIds:undefined}).expect(201)).body;
    const {lines}=(await a.detail(id).expect(200)).body;
    let v=1;
    for(const line of lines) await a.save(id,line.id,{expectedVersion:v++,quantity:line===lines[0]?"9":"11"}).expect(200);
    await a.change(id,"submit",{expectedVersion:v++}).expect(200);
    await db.query("UPDATE role_assignments SET max_approval_quantity=1 WHERE membership_id=$1",[a.member]);
    const capped=await a.detail(id,a.review).expect(200);
    assert.equal(capped.body.review.canApprove,false);
    await a.approve(id,v,capped.headers.etag).expect(403);
    await db.query("UPDATE role_assignments SET max_approval_quantity=2 WHERE membership_id=$1",[a.member]);
    const {headers}=await a.detail(id,a.review).expect(200);
    const key=randomUUID();
    const approve=()=>a.approve(id,v,headers.etag,key);
    await db.query(`CREATE FUNCTION count_fixture_fault() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'injected count fault'; END $$`);
    const second=(await db.query("SELECT variant_id FROM stock_count_lines WHERE id=$1",[lines[1].id])).rows[0].variant_id;
    for(const [table,when] of [
      ["stock_movements","NEW.variant_id='"+second+"' AND NEW.reference LIKE 'COUNT/%'"],
      ["stock_count_commands","NEW.action='POST'"],
      ["audit_logs","NEW.action='COUNT_POST'"],
      ["outbox_events","NEW.event_type='inventory.count_post'"],
    ]){
      await db.query("CREATE TRIGGER count_fault AFTER INSERT ON "+table+" FOR EACH ROW WHEN ("+when+") EXECUTE FUNCTION count_fixture_fault()");
      await approve().expect(500);
      await db.query("DROP TRIGGER count_fault ON "+table);
      assert.equal((await db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'COUNT/%'")).rows[0].count,"0");
      assert.equal((await a.detail(id,a.review)).body.state,"IN_REVIEW");
    }
    await approve().expect(200);
    assert.equal((await db.query("SELECT count(*) FROM stock_movements WHERE reference LIKE 'COUNT/%'")).rows[0].count,"2");
    for(const sql of ["UPDATE stock_balances SET on_hand=24","DELETE FROM stock_count_lines",
      "UPDATE stock_count_commands SET receipt='{}'","UPDATE stock_count_lines SET counted=1","DELETE FROM stock_counts"])
      await assert.rejects(db.query(sql));
    const verifier=app.get(CountVerification);
    const crash=async(claim,phase)=>{
      const worker=new Worker(new URL("./crash.mjs",import.meta.url),
        {workerData:{url:fixture.localDatabase.migrationUrl,claim,phase}});
      try{
        const [reported]=await once(worker,"message",{signal:globalThis.AbortSignal.timeout(20000)});
        assert.equal(reported,phase);
      }finally{await worker.terminate();}
    };
    const [aborted,done]=await verifier.claim(2);
    await db.query("UPDATE outbox_events SET lease_until=now()+interval '1 minute' WHERE consumer='count-verification' AND state='LEASED'");
    await verifier.process({...aborted,generation:aborted.generation+1});
    await crash(aborted,"before");
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='count-verification'")).rows[0].count,"0");
    await crash(done,"after");
    await verifier.process(done);
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='count-verification'")).rows[0].count,"1");
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[aborted.job]);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startCountVerification(verifier,connection,"cnt-"+randomUUID(),randomBytes(32));
      try{
        for(let i=0;i<100;i++){
          if((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='count-verification'")).rows[0].count==="3")break;
          await setTimeout(100);
        }
      }finally{await stop();}
    });
    await verifier.process(aborted);
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='count-verification'")).rows[0].count,"3");
    assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"4");
  });
});
