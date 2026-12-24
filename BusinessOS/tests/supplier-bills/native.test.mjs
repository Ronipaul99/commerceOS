import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {setTimeout} from "node:timers/promises";
import {performance} from "node:perf_hooks";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {withImportWorker} from "../imports/fixtures.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
import {parseBill,compare} from "../../apps/api/dist/supplier-bills/model.js";
import {BillVerification,startBillVerification} from "../../apps/api/dist/supplier-bills/verification.js";
import {setup,seed,origin} from "./fixture.mjs";

test("SB01 closed evidence, calendar dates, exact extension and allocation warnings",()=>{
  const variantId=randomUUID(),receipt=randomUUID();
  const body={receiptIds:[receipt],invoiceDate:"2026-12-01",dueDate:"2027-01-01",reference:"IN-09",note:"",
    shippingMinor:"0",totalMinor:"2",lines:[{variantId,quantity:"0.5",unitCostMinor:"5",taxMinor:"0"}]};
  for(const patch of [{paid:true},{tenantId:randomUUID()},{dueDate:"2026-02-29"},{invoiceDate:"2027-02-12"},
    {receiptIds:[receipt,receipt]},{totalMinor:"1.01"},{reference:" "},{lines:[...body.lines,...body.lines]}])
    assert.throws(()=>parseBill({...body,...patch}));
  for(const exponent of [0,2,3]){
    const result=compare({currency:"TST",exponent,shippingMinor:"5",
      receipts:[{id:receipt,invoiceReference:"DIFFERENT",lines:[{variantId,received:"0.5",accepted:"0.5",rejected:"0",damaged:"0"}]}],
      lines:[{variantId,scale:3,ordered:"1",unitCostMinor:"5",taxMinor:"1"}]},parseBill(body));
    assert.equal(result.calculatedMinor,"2");
    assert.deepEqual(result.flags,["REFERENCE","SHIPPING","SHIPPING_SCOPE"]);
    assert.deepEqual(result.lines[0].flags,["TAX","TAX_SCOPE"]);
  }
});

test("SB02–03 SC-05, permissions, variance, rollback, duplicate protection and inbox",{timeout:280000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config,...commitFixture().options},async f=>{
    const a=await seed(f,config),b=await seed(f,config,"Tenant B",false);
    const {db,app}=f;
    const anchor="/receipts/"+a.first.id;
    const current=await a.read(anchor).expect(200);
    assert.equal(current.headers.etag,'"2-2"');
    assert.equal(current.body.receipts.length,2);
    assert.equal(current.body.lines[0].open,"0");
    const page=await a.read("/receipts?limit=1").expect(200);
    assert.ok(page.body.nextCursor);
    await b.read("/receipts?limit=1&cursor="+page.body.nextCursor).expect(400);
    await b.read(anchor).expect(404);
    await b.save(a.body).expect(404);
    await a.save({...a.body,receiptIds:[a.first.id,b.first.id]}).expect(404);
    await a.reviewer("get","supplier-bills").expect(403);
    config.revoked.add(a.membershipId+"write");
    await a.save().expect(403);
    config.revoked.clear();
    await a.save().unset("X-CSRF-Token").expect(403);
    await a.save({...a.body,paid:true}).expect(400);
    await a.save(a.body,randomUUID(),"2-1").expect(409);
    const changed={...a.body,lines:[{...a.body.lines[0],quantity:"11",unitCostMinor:"260",taxMinor:"10"}]};
    const check=await a.preview(changed).expect(200);
    assert.deepEqual(check.body.lines[0].flags,["QUANTITY","QUALITY","PRICE","TAX"]);
    assert.deepEqual(check.body.flags,["TOTAL"]);
    assert.equal(check.body.calculatedMinor,"2870");
    assert.equal((await a.read()).body.items.length,0);
    await db.query(`CREATE FUNCTION bill_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER bill_fault BEFORE INSERT ON supplier_bill_receipts FOR EACH ROW EXECUTE FUNCTION bill_fault()`);
    const key=randomUUID();
    await a.save(changed,key).expect(503);
    for(const sql of ["SELECT * FROM supplier_bills","SELECT * FROM outbox_events WHERE consumer='bill-verification'"])
      assert.equal((await db.query(sql)).rowCount,0);
    await db.query("DROP TRIGGER bill_fault ON supplier_bill_receipts");
    const start=performance.now();
    const race=await Promise.all(Array.from({length:8},()=>a.save(changed,key)));
    t.diagnostic("8 concurrent same-key requests "+Math.round(performance.now()-start)+" ms");
    for(const res of race){assert.equal(res.status,201,JSON.stringify(res.body));assert.deepEqual(res.body,race[0].body);}
    const path="/"+race[0].body.id;
    const detail=(await a.read(path).expect(200)).body;
    assert.equal(detail.note,a.body.note);
    assert.equal(detail.reference,"INV-A");
    assert.equal(detail.comparison,"REVIEW");
    assert.equal(detail.totalMinor,"2500");
    assert.deepEqual([detail.currency,detail.exponent],["INR",2]);
    assert.equal(detail.lines[0].accepted,"9");
    assert.equal(detail.lines[0].damaged,"1");
    assert.equal(detail.receipts.length,2);
    assert.ok(!("paid" in detail));
    await b.read(path).expect(404);
    const journalPage=(await a.read("?receiptId="+a.first.id).expect(200)).body;
    assert.equal(journalPage.items[0].reference,"INV-A");
    assert.ok(!("note" in journalPage.items[0]) && !("evidence" in journalPage.items[0]));
    assert.deepEqual((await b.read("?receiptId="+a.first.id).expect(200)).body.items,[]);
    await a.save({...changed,reference:"OTHER"},key).expect(409);
    await a.save({...changed,reference:"OTHER"}).expect(409);
    assert.equal((await a.read("/receipts")).body.items.length,0);
    const rights=a.p.grants[a.membershipId];
    delete a.p.grants[a.membershipId];
    await a.read(path).expect(404);
    await a.save(changed,key).expect(404);
    assert.deepEqual((await a.read()).body.items,[]);
    a.p.grants[a.membershipId]=rights;
    const pos=(await a.positions()).body.items[0];
    assert.deepEqual([pos.onHand,pos.available,pos.quarantined],["9","9","1"]);
    const second=await a.make();
    const delivered=(await a.receive({...a.delivery("NEXT","10","10","0"),orderId:second}).expect(201)).body;
    const duplicate={...a.body,reference:" inv-a ",receiptIds:[delivered.id]};
    await a.save(duplicate,randomUUID(),"2-1").expect(409);
    const results=await Promise.all([b.save(),b.save()]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
    assert.equal(results.find(r=>r.status===201).body.comparison,"MATCHED");
    await assert.rejects(db.query("DELETE FROM supplier_bills"),{code:"23514"});
    const journal=await db.query("SELECT snapshot,evidence FROM supplier_bills");
    assert.equal(journal.rowCount,2);
    assert.ok(journal.rows.every(r=>!JSON.stringify(r.snapshot).includes("INV-A")&&!r.evidence.includes(a.body.note)));
    const service=app.get(BillVerification),[job]=await service.claim(1);
    await service.process({...job,generation:job.generation+1});
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[job.job]);
    const count=async()=>Number((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='bill-verification'")).rows[0].count);
    assert.equal(await count(),0);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startBillVerification(service,connection,"bills-"+randomUUID(),randomBytes(32));
      try{for(let i=0;i<150 && await count()<2;i++)await setTimeout(100);}finally{await stop();}
    });
    await service.process(job);
    assert.equal(await count(),2);
    const plan=(await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM supplier_bills WHERE tenant_id=$1 ORDER BY number DESC LIMIT 25",
      [a.tenantId])).rows[0]["QUERY PLAN"][0];
    t.diagnostic(plan.Plan.Plans[0]["Node Type"]+" "+plan["Execution Time"]+" ms");
  });
});
