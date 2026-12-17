import assert from "node:assert/strict";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { setup,seed,origin } from "./fixture.mjs";
import {randomBytes,randomUUID} from "node:crypto";
import {setTimeout} from "node:timers/promises";
import {withImportWorker} from "../imports/fixtures.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
import {startStockSweep} from "../../apps/api/dist/inventory/stock-sweep.js";
import {MonitorVerification,startMonitorVerification} from "../../apps/api/dist/inventory/verification.js";

test("SM10-04 signed scheduler, tenant fairness, stale generation, rollback, exhaustion and inbox",{timeout:200000},async t=>{
 const config=setup(), imports=commitFixture();
 config.inventory.monitor.pageSize=1;
 await withWorkspaceFixture({origin,...config,...imports.options},async f=>{
  const a=await seed(f,config), b=await seed(f,config,"Tenant B");
  await a.post({quantity:"3"}).expect(201);
  await a.post({variantId:a.second,reference:"SECOND",quantity:"1"}).expect(201);
  await b.post({quantity:"3"}).expect(201);
  const {db,app}=f,{sweep}=a;
  await a.set("2").expect(200);
  await a.post({operation:"ISSUE",quantity:"1",reference:"ISSUE",expectedVersion:1}).expect(201);
  const first=(await sweep.claim(1))[0];
  await sweep.process(first);
  const second=(await sweep.claim(1))[0];
  assert.notEqual(first.tenant,second.tenant);
  await sweep.process(second);
  const job=(await sweep.claim(1))[0];
  assert.equal(job.tenant,a.tenantId);
  await sweep.process({...job,generation:job.generation+1});
  assert.equal((await db.query("SELECT attempts FROM stock_sweeps WHERE id=$1",[job.job])).rows[0].attempts,1);
  await db.query("UPDATE stock_sweeps SET attempts=5,due_at=now() WHERE id=$1",[job.job]);
  await sweep.expire();
  await assert.rejects(sweep.retry({},job),e=>e.status===403);
  const caller=Symbol();
  config.inventory.monitor.recoveryOperator=async(_tx,actor,tenant,id)=>actor===caller&&tenant===a.tenantId&&id===job.job?
    {tenantId:tenant,membershipId:a.membershipId,userId:a.session.userId}:undefined;
  assert.equal(await sweep.retry(caller,job),true);
  assert.equal(await sweep.retry(caller,job),false);
  await sweep.process(job);
  await b.corrupt(8);
  await db.query("UPDATE stock_sweeps SET due_at=now()");
  await db.query(`CREATE FUNCTION fail_drift() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'injected'; END $$;
    CREATE TRIGGER fail_drift AFTER INSERT ON outbox_events FOR EACH ROW WHEN (NEW.event_type='inventory.monitor_drift') EXECUTE FUNCTION fail_drift()`);
  const claims=await sweep.claim(2);
  await assert.rejects(sweep.process(claims.find(c=>c.tenant===b.tenantId)),/injected/);
  assert.equal((await b.list("DRIFT")).body.items.length,0);
  await db.query("DROP TRIGGER fail_drift ON outbox_events");
  await db.query("UPDATE stock_sweeps SET due_at=now()");
  await withImportWorker(app,async(_,connection)=>{
    const prefix="monitor-"+randomUUID(),key=randomBytes(32);
    const stop=await startStockSweep(sweep,connection,prefix,key);
    const verify=await startMonitorVerification(app.get(MonitorVerification),connection,prefix,key);
    try{
      for(let n=0;n<120;n++){
        const {rows}=await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='monitor-verification'");
        if(rows[0].count==="3")break;
        await setTimeout(100);
      }
    }finally{await stop();await verify();}
  });
  assert.equal((await a.list("LOW")).body.items[0].available,"2");
  assert.equal((await b.list("DRIFT")).body.items[0].onHand,"8");
  assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='monitor-verification'")).rows[0].count,"3");
  assert.equal((await db.query("SELECT count(*) FROM stock_sweeps WHERE completed_at IS NOT NULL")).rows[0].count,"2");
  t.diagnostic("Two tenants completed with page size 1. Three verified events.");
 });
});
