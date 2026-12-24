import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {performance} from "node:perf_hooks";
import {setTimeout} from "node:timers/promises";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
import {withImportWorker} from "../imports/fixtures.mjs";
import {origin,setup,seed} from "./fixture.mjs";
import {parseReceipt} from "../../apps/api/dist/goods-receipts/model.js";
import {ReceiptVerification,startReceiptVerification} from "../../apps/api/dist/goods-receipts/verification.js";

test("GR03-01 exact splits, closed inputs and evidence",()=>{
  const item={variantId:randomUUID(),received:"0.00000003",accepted:"0.00000001",damaged:"0.00000002",rejected:"0",inspectionNote:"Damaged"};
  const body={orderId:randomUUID(),locationId:randomUUID(),deliveryReference:"SHIP-A",lines:[item]};
  assert.equal(parseReceipt(body).lines[0].precision,8);
  for(const change of [{accepted:"-1"},{accepted:"0"},{received:"0"},{damaged:"0.000000001"},{damaged:"NaN"},
    {unitCostMinor:"0"},{inspectionNote:""},{lotReference:"https://example.test"}])
    assert.throws(()=>parseReceipt({...body,lines:[{...item,...change}]}));
  assert.throws(()=>parseReceipt({...body,lines:[item,item]}));
});

test("GR03-02 to 05 SC-05, checker, tenant, faults, concurrent receipt and outbox",{timeout:260000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config,...commitFixture().options},async f=>{
    const a=await seed(f,config),b=await seed(f,config,"Tenant B");
    const {db,app}=f;
    const balance=async(qty,q)=>{
      const pos=(await a.positions().expect(200)).body.items[0];
      assert.deepEqual([pos.onHand,pos.available,pos.quarantined],[qty,qty,q]);
    };
    const orderPath="purchase-orders/"+a.orderId,body=a.delivery();
    await balance("0","0");
    assert.equal((await a.get("/orders").expect(200)).body.items.length,1);
    const current=await a.order().expect(200);
    assert.equal(current.headers.etag,'"2-0"');
    assert.equal(current.body.lines[0].open,"10");
    await b.get("/orders/"+a.orderId).expect(404);
    await b.receive(body).expect(404);
    await a.receive({...body,locationId:b.position.locationId}).expect(404);
    await a.receive({...body,locationId:a.otherBranch.locationId}).expect(404);
    await a.receive({...body,tenantId:b.tenantId}).expect(400);
    await a.receive(body).unset("X-CSRF-Token").expect(403);
    await a.reviewer("get","goods-receipts").expect(403);
    await a.receive(a.delivery("EXCESS","11","11","0")).expect(409);
    await a.post({reference:"GRN/"+randomUUID()}).expect(422);
    const checker=a.p.grants[a.member];
    delete a.p.grants[a.member];
    await a.receive(body).expect(409);
    a.p.grants[a.member]=checker;
    await balance("0","0");
    await db.query(`CREATE FUNCTION grn_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER grn_fault BEFORE INSERT ON receipt_lines FOR EACH ROW EXECUTE FUNCTION grn_fault()`);
    const key=randomUUID();
    await a.receive(body,"2-0",key).expect(503);
    await balance("0","0");
    for(const table of ["goods_receipts","stock_movements","adjustments"])assert.equal((await db.query("SELECT * FROM "+table)).rowCount,0);
    await db.query("DROP TRIGGER grn_fault ON receipt_lines");
    for(const table of ["adjustments","outbox_events"]){
      await db.query("CREATE TRIGGER grn_fault BEFORE INSERT ON "+table+" FOR EACH ROW "+
        (table==="outbox_events"?"WHEN (NEW.consumer='receipt-verification') ":"")+"EXECUTE FUNCTION grn_fault()");
      await a.receive(body,"2-0",key).expect(503);
      await balance("0","0");
      await db.query("DROP TRIGGER grn_fault ON "+table);
    }
    const [first,same]=await Promise.all([a.receive(body,"2-0",key),a.receive(body,"2-0",key)]);
    assert.deepEqual(same.body,first.body);
    assert.equal(first.status,201,JSON.stringify(first.body));
    const path="/"+first.body.id;
    assert.deepEqual((await a.receive(body,"2-0",key).expect(201)).body,first.body);
    await a.receive({...body,deliveryReference:" del-001 "},"2-1").expect(409);
    await a.receive({...body,deliveryReference:"ALTERED"},"2-0",key).expect(409);
    await b.get(path).expect(404);
    const owner=a.p.grants[a.membershipId];
    delete a.p.grants[a.membershipId];
    await a.get(path).expect(404);
    await a.receive(body,"2-0",key).expect(404);
    assert.deepEqual((await a.get("").expect(200)).body.items,[]);
    a.p.grants[a.membershipId]=owner;
    await balance("5","0");
    const detail=async()=> (await a.get(path).expect(200)).body;
    const note=await detail();
    assert.equal(note.lines[0].lotReference,"BATCH-A");
    assert.equal(note.lines[0].unitCostMinor,"250");
    assert.deepEqual([note.currency,note.exponent],["INR",2]);
    assert.equal(note.lines[0].dispositions[0].state,"PENDING");
    assert.equal((await a.order()).body.lines[0].open,"4");
    assert.equal((await a.send("get",orderPath)).body.lines[0].remaining,"4");
    await a.send("post",orderPath+"/revise",{...a.draft,reason:"Changed"},2).expect(409);
    await a.send("post",orderPath+"/cancel",{reason:"Cancel"},2).expect(409);
    await a.approve(note.lines[0].dispositions[0].adjustmentId);
    await balance("5","1");
    assert.ok((await detail()).lines[0].dispositions[0].quarantineId);
    await a.send("post","inventory/adjustments",{...a.position,expectedVersion:1,reference:"REVERSE-GRN",
      reversesId:first.body.lines[0].movementId,reasonCode:"ENTRY_ERROR"}).expect(409);
    const start=performance.now();
    const race=await Promise.all(Array.from({length:50},(_,i)=>a.receive(a.delivery("LAST-"+i,"4","4","0"),"2-1")));
    t.diagnostic("50 competing receipts "+Math.round(performance.now()-start)+" ms");
    assert.equal(race.filter(r=>r.status===201).length,1);
    assert.equal(race.filter(r=>r.status===409).length,49);
    const end=(await a.order()).body;
    assert.equal(end.progress,"RECEIVED");
    assert.deepEqual([end.lines[0].received,end.lines[0].accepted,end.lines[0].damaged,end.lines[0].open],["10","9","1","0"]);
    await balance("9","1");
    assert.equal((await a.get("/orders")).body.items.length,0);
    const history=await a.get("?limit=1").expect(200);
    assert.ok(history.body.nextCursor);
    await b.get("?limit=1&cursor="+history.body.nextCursor).expect(400);
    await a.get("?limit=1&cursor="+history.body.nextCursor).expect(200);
    await a.send("post",orderPath+"/close",{reason:"Late",lines:[],all:true},2).expect(409);
    await assert.rejects(db.query("DELETE FROM goods_receipts"),{code:"23514"});
    const refused=await b.receive(b.delivery("DEL-001","2","0","0","2")).expect(201);
    assert.equal(refused.body.lines[0].movementId,null);
    const adj=(await b.get("/"+refused.body.id)).body.lines[0].dispositions[0];
    await b.receive(b.delivery("B2","4","4","0"),"2-1").expect(201);
    await b.approve(adj.adjustmentId);
    await b.send("post","purchase-orders/"+b.orderId+"/close",{reason:"Short",all:true,lines:[]},2).expect(201);
    const closed=(await b.order()).body;
    assert.equal(closed.progress,"CLOSED");
    assert.deepEqual([closed.lines[0].cancelled,closed.lines[0].open],["4","0"]);
    const service=app.get(ReceiptVerification),[job]=await service.claim(1);
    await service.process({...job,generation:job.generation+1});
    const count=async()=>Number((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='receipt-verification'")).rows[0].count);
    assert.equal(await count(),0);
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[job.job]);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startReceiptVerification(service,connection,"grn-"+randomUUID(),randomBytes(32));
      try {for(let i=0;i<150 && await count()<4;i++)await setTimeout(100);}
      finally{await stop();}
    });
    await service.process(job);
    assert.equal(await count(),4);
    const plan=(await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT sum(received) FROM receipt_lines WHERE tenant_id=$1 AND order_id=$2 AND variant_id=$3",
      [a.tenantId,a.orderId,a.id])).rows[0]["QUERY PLAN"][0];
    const nextOrder=await a.make();
    const delivery={...a.delivery("RACE","1","1","0"),orderId:nextOrder};
    const concurrent=await Promise.all([a.receive(delivery),a.send("post","purchase-orders/"+nextOrder+"/cancel",{reason:"Cancel"},2)]);
    assert.equal(concurrent.filter(r=>r.status===201).length,1);
    assert.ok(concurrent.every(r=>[201,404,409].includes(r.status)));
    const third=await b.make();
    const different=await Promise.all([a.get(""),b.receive({...b.delivery("OTHER","1","1","0"),orderId:third})]);
    assert.deepEqual(different.map(r=>r.status),[200,201]);
    const [exhausted]=await service.claim(1);
    await db.query("UPDATE outbox_events SET dispatch_attempts=5,lease_until=now()-interval '1 second' WHERE event_id=$1",[exhausted.job]);
    await service.expire();
    assert.equal((await db.query("SELECT state FROM outbox_events WHERE event_id=$1",[exhausted.job])).rows[0].state,"DEAD_LETTER");
    await service.process(exhausted);
    assert.equal(await count(),4);
    t.diagnostic(plan.Plan.Plans[0]["Node Type"]+" "+plan["Execution Time"]+" ms");
  });
});
test("GR03-06 large order and unique piece custody",{timeout:200000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async f=>{
    const a=await seed(f,config);
    const variants=(await f.db.query(`INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes)
      SELECT tenant_id,gen_random_uuid(),product_id,'BOX-'||n,'Box '||n,'ACTIVE',false,'{}' FROM catalog_variants
      CROSS JOIN generate_series(1,50) n WHERE tenant_id=$1 AND id=$2 RETURNING id`,[a.tenantId,a.id])).rows;
    for(const {id} of variants){
      config.units.set(a.tenantId+id,{unit:"KG",scale:3});
      config.positions.get(a.tenantId).push({...a.p,variantId:id});
    }
    const lines=variants.map(({id})=>({...a.draft.lines[0],variantId:id}));
    const orderId=await a.make({...a.draft,lines});
    const body=a.delivery("FIFTY","1","1","0");
    const start=performance.now();
    const res=await a.receive({...body,orderId,lines:lines.map(l=>({...body.lines[0],variantId:l.variantId}))});
    t.diagnostic("50-line clean receipt "+Math.round(performance.now()-start)+" ms");
    assert.equal(res.status,201,JSON.stringify(res.body));
    assert.equal(new Set(res.body.lines.map(l=>l.movementId)).size,50);
    config.positions.get(a.tenantId).push({...a.p,variantId:a.second});
    const piece=await a.make({...a.draft,lines:[{...a.draft.lines[0],quantity:"1",variantId:a.second}]});
    const damaged=a.delivery("PIECE","1","0","1");
    damaged.orderId=piece;damaged.lines[0].variantId=a.second;
    await a.receive(damaged).expect(409);
    await f.db.query("UPDATE role_assignments SET approval_unit_code='EA' WHERE membership_id=$1",[a.member]);
    await a.receive(damaged).expect(201);
    await a.post({variantId:a.second,quantity:"1"}).expect(409);
  });
});
