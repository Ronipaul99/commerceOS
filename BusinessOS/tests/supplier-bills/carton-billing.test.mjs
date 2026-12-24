import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {deliveryPlan} from "../goods-receipts/carton-fixture.mjs";
import {seed} from "../goods-receipts/fixture.mjs";
import {origin,setup} from "./fixture.mjs";

test("SB05 scanned boxes cannot authorize costs, create payables or override review",{timeout:240000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async f=>{
    const {a,first,last,orderId,receipt}=await deliveryPlan(f,config);
    const b=await seed(f,config,"Tenant B");
    const lookup=code=>a.get("/cartons/lookup?code="+encodeURIComponent(code));
    const receive=(box,body,tag="2-0")=>a.send("post","goods-receipts/cartons/"+box.cartonId+"/receive",body,tag);
    const save=(body,tag="2-1",key)=>a.send("post","supplier-bills",body,tag,key);
    const state=async()=> (await f.db.query(`SELECT
      (SELECT count(*)::int FROM supplier_bills WHERE tenant_id=$1) bills,
      (SELECT count(*)::int FROM supplier_bill_receipts WHERE tenant_id=$1) links,
      (SELECT count(*)::int FROM outbox_events WHERE tenant_id=$1 AND event_type='purchasing.supplier_bill_recorded') events,
      (SELECT count(*)::int FROM goods_receipts WHERE tenant_id=$1 AND order_id=$2) grns,
      (SELECT coalesce(sum(signed_quantity),0)::int FROM stock_movements WHERE tenant_id=$1) stock`,
    [a.tenantId,orderId])).rows[0];
    const prices=async()=> (await f.db.query(`SELECT variant_id,unit_cost_minor::text AS cost
      FROM po_lines WHERE tenant_id=$1 AND order_id=$2 AND version=2 ORDER BY position`,[a.tenantId,orderId])).rows;
    const approved=await prices();
    assert.deepEqual(approved.map(p=>p.cost),["10000","12500"]);
    const empty={bills:0,links:0,events:0,grns:0,stock:0};
    const start=Date.now();
    const scan=(await lookup("000BOX").expect(200)).body.preview;
    assert.equal(scan.totalMinor,"150000");
    assert.equal(scan.cartonId,first.cartonId);
    await a.get("/cartons/lookup?code=000BOX&totalMinor=1").expect(400);
    await lookup("000BOX|total=1").expect(404);
    const box={source:"SUPPLIER",checkedCode:"000BOX",receipt:{...receipt,invoiceReference:"SB-0001"}};
    await receive(first,{...box,totalMinor:"1"}).expect(400);
    await receive(first,{...box,receipt:{...box.receipt,lines:receipt.lines.map(l=>({...l,unitCostMinor:"1"}))}}).expect(400);
    await receive(first,{...box,checkedCode:last.code,source:"PLANNED"}).expect(404);
    assert.deepEqual(await state(),empty);

    const grn=(await receive(first,box).expect(201)).body.result;
    assert.equal((await lookup(first.code).expect(200)).body.receiptId,grn.id);
    const replay=(await receive(first,box).expect(201)).body;
    assert.equal(replay.alreadyPosted,true);
    assert.equal(replay.result.id,grn.id);
    const received={...empty,grns:1,stock:13};
    assert.deepEqual(await state(),received);
    const anchor="supplier-bills/receipts/"+grn.id;
    await b.send("get",anchor).expect(404);
    const source=await a.send("get",anchor).expect(200);
    assert.equal(source.headers.etag,'"2-1"');
    assert.equal(source.body.orderId,orderId);
    assert.equal(source.body.receipts[0].invoiceReference,"SB-0001");
    assert.deepEqual(source.body.lines.map(l=>[l.unitCostMinor,l.open]),[["10000","2"],["12500","4"]]);
    const bill={reference:"SB-0001",invoiceDate:"2026-12-24",dueDate:"2027-01-24",note:"Supplier follow-up",
      receiptIds:[grn.id],shippingMinor:"0",totalMinor:"150000",lines:[
        {variantId:a.id,quantity:"10",unitCostMinor:"10000",taxMinor:"0"},
        {variantId:a.second,quantity:"5",unitCostMinor:"12600",taxMinor:"100"}]};
    await b.send("post","supplier-bills",bill,"2-1").expect(404);
    await save({...bill,receiptIds:[first.cartonId]}).expect(404);
    await save({...bill,comparison:"MATCHED"}).expect(400);
    await save({...bill,paid:true}).expect(400);
    await save({...bill,cartonCode:first.code}).expect(400);
    await save(bill,"2-0").expect(409);
    await save(bill).unset("X-CSRF-Token").expect(403);
    config.revoked.add(a.membershipId+"write");
    await save(bill).expect(403);
    config.revoked.clear();
    const positions=config.positions.get(a.tenantId),removed=positions.pop();
    await a.send("get",anchor).expect(404);
    await save(bill).expect(404);
    positions.push(removed);
    const preview=(await a.send("post","supplier-bills/preview",bill,"2-1").expect(200)).body;
    t.diagnostic("Supplier scan through validation probes and comparison "+(Date.now()-start)+" ms");
    function checkReview(detail){
      assert.equal(detail.comparison,"REVIEW");
      assert.deepEqual(detail.flags,["TOTAL"]);
      assert.deepEqual([detail.currency,detail.exponent,detail.totalMinor,detail.calculatedMinor],["INR",2,"150000","163100"]);
      const large=detail.lines.find(l=>l.quote.variantId===a.second);
      assert.deepEqual(large.flags,["QUANTITY","QUALITY","PRICE","TAX"]);
      assert.deepEqual([large.received,large.accepted,large.damaged,large.billed.quantity],["4","3","1","5"]);
      assert.deepEqual([large.quote.unitCostMinor,large.billed.unitCostMinor],["12500","12600"]);
      assert.ok(!("paid" in detail));
    }
    checkReview(preview);
    assert.deepEqual(await state(),received);
    const key=randomUUID();
    const [saved,retried]=await Promise.all([save(bill,"2-1",key).expect(201),save(bill,"2-1",key).expect(201)]);
    assert.deepEqual(saved.body,retried.body);
    assert.equal(saved.body.comparison,"REVIEW");
    const path="supplier-bills/"+saved.body.id;
    checkReview((await a.send("get",path).expect(200)).body);
    await b.send("get",path).expect(404);
    await save({...bill,reference:"OTHER"}).expect(409);
    await save({...bill,totalMinor:"1"},"2-1",key).expect(409);
    assert.equal((await lookup("000BOX").expect(200)).body.receiptId,grn.id);
    assert.deepEqual(await state(),{...received,bills:1,links:1,events:1});

    const second=(await lookup(last.code).expect(200)).body.preview;
    assert.equal(second.totalMinor,"70000");
    const next={source:"PLANNED",checkedCode:last.code,receipt:{...receipt,deliveryReference:"DEL-B",invoiceReference:"SB-0002",
      lines:second.lines.map(l=>({variantId:l.variantId,received:l.quantity,accepted:l.quantity,damaged:"0",rejected:"0"}))}};
    const clean=(await receive(last,next,"2-1").expect(201)).body.result;
    const matched={...bill,receiptIds:[clean.id],reference:"SB-0002",totalMinor:"70000",
      lines:[{...bill.lines[0],quantity:"2"},{variantId:a.second,quantity:"4",unitCostMinor:"12500",taxMinor:"0"}]};
    await save({...matched,reference:" sb-0001 "},"2-2").expect(409);
    assert.deepEqual(await state(),{bills:1,links:1,events:1,grns:2,stock:19});
    const cleanDraft=(await save(matched,"2-2").expect(201)).body;
    assert.equal(cleanDraft.comparison,"MATCHED");
    assert.deepEqual(await state(),{bills:2,links:2,events:2,grns:2,stock:19});
    assert.deepEqual(await prices(),approved);
    const stored=(await a.get("/"+grn.id).expect(200)).body;
    assert.deepEqual(stored.lines.map(l=>l.unitCostMinor).sort(),["10000","12500"]);
    checkReview((await a.send("get",path).expect(200)).body);
  });
});
