import assert from "node:assert/strict";
import { test } from "node:test";
import { performance } from "node:perf_hooks";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { origin,seed,setup,root } from "./fixture.mjs";

test("TR09-08 bounded dispatch and hot stock history",{timeout:240000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const {db}=fixture;
    const a=await seed(fixture,config,"Tenant A"), b=await seed(fixture,config,"Tenant B");
    const {branchId,locationId}=a.position;
    const args=[a.tenantId,branchId,locationId,a.id,a.membershipId,a.session.userId];
    const newRows=await db.query(`INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes)
      SELECT tenant_id,gen_random_uuid(),product_id,'LOAD-'||n,'Load','ACTIVE',false,attributes
      FROM catalog_variants CROSS JOIN generate_series(1,24) n WHERE tenant_id=$1 AND id=$2 RETURNING id`,[a.tenantId,a.id]);
    for(const row of newRows.rows) config.units.set(a.tenantId+row.id,{unit:"KG",scale:3});
    // Disposable, generated load history. Production commands must go through the API.
    for(let from=1;from<=10000;from+=500) await db.query(`INSERT INTO stock_movements(tenant_id,id,branch_id,location_id,variant_id,sku_snapshot,unit,scale,
      one_piece,operation,signed_quantity,quantity_after,version,source_type,source_id,reference,reason_code,occurred_at,
      membership_id,user_id,request_id,key_digest,fingerprint)
      SELECT $1,gen_random_uuid(),$2,$3,id,normalized_sku,'KG',3,false,'RECEIPT',1,n,n,'MANUAL',ref,ref,
        'RECEIPT',now(),$5,$6,gen_random_uuid(),ref,ref
      FROM (SELECT id,normalized_sku,n,normalized_sku||'/'||n AS ref FROM catalog_variants
        CROSS JOIN LATERAL generate_series(CASE WHEN id=$4 THEN $7::int ELSE 1 END,CASE WHEN id=$4 THEN $7::int+499 ELSE 1 END) n
        WHERE tenant_id=$1 AND (id=$4 OR (normalized_sku LIKE 'LOAD-%' AND substring(normalized_sku from '^LOAD-([0-9]+)$')::integer BETWEEN $7::int AND $7::int+499))) r ORDER BY id,n`,[...args,from]);
    assert.equal((await db.query("SELECT count(*) FROM stock_balances WHERE tenant_id=$1",[a.tenantId])).rows[0].count,"25");
    await db.query("ANALYZE stock_movements"); await db.query("ANALYZE stock_balances");
    for(const [name,sql,values] of [
      ["grid","SELECT variant_id FROM stock_balances WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 ORDER BY variant_id LIMIT 25",args.slice(0,3)],
      ["prefix","SELECT sum(signed_quantity) OVER (ORDER BY version) FROM stock_movements WHERE tenant_id=$1 AND variant_id=$2 AND location_id=$3",[a.tenantId,a.id,locationId]],
    ]) {
      const plan=(await db.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+sql,values)).rows[0]["QUERY PLAN"][0];
      t.diagnostic(name+" "+plan.Plan["Node Type"]+" "+plan["Execution Time"]+"ms, shared hits "+plan.Plan["Shared Hit Blocks"]);
    }
    const variants=[a.id,...newRows.rows.map(r=>r.id)];
    a.route.variants=variants;
    const start=performance.now();
    const [id,response]=await Promise.all([a.prepare("1","dispatch",{lines:variants.map(variantId=>({variantId,quantity:"0.1"}))}),b.read()]);
    assert.equal(response.status,200);
    const view=await a.detail(id).expect(200);
    assert.equal(view.body.lines.length,25);
    assert.ok(view.body.lines.every(l=>l.outstanding==="0.1"&&l.destination.available==="0"));
    t.diagnostic("25-line request to transit with tenant B read and detail "+(performance.now()-start)+" ms");
    // Seed historical requests in the disposable fixture only. Keep all evidence guards active.
    for(let batch=0;batch<100;batch++) await db.query(`DO $$
    DECLARE h stock_transfers; l transfer_lines; c transfer_commands; a audit_logs; o outbox_events;
    BEGIN
      SELECT * INTO STRICT h FROM stock_transfers WHERE state='IN_TRANSIT';
      SELECT * INTO STRICT l FROM transfer_lines WHERE transfer_id=h.id LIMIT 1;
      SELECT * INTO STRICT c FROM transfer_commands WHERE transfer_id=h.id AND action='REQUEST';
      SELECT * INTO STRICT o FROM outbox_events WHERE event_id=c.event_id;
      SELECT * INTO STRICT a FROM audit_logs WHERE resource_id=h.id AND action='TRANSFER_REQUEST';
      h.version:=1; h.state:='REQUESTED'; h.updated_at:=h.created_at;
      FOR i IN 1..${batch===0?99:100} LOOP
        h.id:=gen_random_uuid(); l.id:=gen_random_uuid(); l.transfer_id:=h.id;
        c.id:=gen_random_uuid(); c.transfer_id:=h.id; c.key_digest:=replace(c.id::text,'-','')||repeat('0',32);
        c.request_id:=gen_random_uuid(); c.event_id:=gen_random_uuid();
        c.receipt:=c.receipt||jsonb_build_object('transferId',h.id,'commandId',c.id);
        o.event_id:=c.event_id; o.aggregate_id:=h.id; o.correlation_id:=c.request_id; o.causation_id:=c.id;
        o.payload:=o.payload||jsonb_build_object('transferId',h.id);
        a.id:=gen_random_uuid(); a.resource_id:=h.id; a.request_id:=c.request_id::text; a.source_id:=h.id;
        INSERT INTO stock_transfers SELECT h.*;
        INSERT INTO transfer_lines SELECT l.*;
        INSERT INTO transfer_commands SELECT c.*;
        INSERT INTO audit_logs SELECT a.*;
        INSERT INTO outbox_events SELECT o.*;
      END LOOP;
    END $$`);
    await db.query("ANALYZE stock_transfers");
    assert.equal((await db.query("SELECT count(*) FROM stock_transfers")).rows[0].count,"10000");
    const plan=(await db.query("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM stock_transfers WHERE tenant_id=$1 AND route_id=$2 ORDER BY updated_at DESC,id DESC LIMIT 25",[a.tenantId,a.route.id])).rows[0]["QUERY PLAN"][0];
    const times=[];
    for(let i=0;i<20;i++){
      const begin=performance.now();
      const response=await a.send("get",root).expect(200);
      times.push(performance.now()-begin);
      assert.equal(response.body.items.length,25);
      assert.ok(response.body.nextCursor);
    }
    times.sort((x,y)=>x-y);
    t.diagnostic(JSON.stringify({plan:plan.Plan.Plans[0]["Node Type"],hits:plan.Plan["Shared Hit Blocks"],queryMs:plan["Execution Time"],p50:times[9],p95:times[18]}));
  });
});
