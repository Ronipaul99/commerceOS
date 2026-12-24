import assert from "node:assert/strict";
import { test } from "node:test";
import { performance } from "node:perf_hooks";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { origin,seed,setup,root } from "./fixture.mjs";

test("CNT08-08 full bounded count and hot stock history",{timeout:240000},async t=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const {db}=fixture;
    const a=await seed(fixture,config,"Tenant A"), b=await seed(fixture,config,"Tenant B");
    const {branchId,locationId}=a.position;
    const args=[a.tenantId,branchId,locationId,a.id,a.membershipId,a.session.userId];
    const newRows=await db.query(`INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes)
      SELECT tenant_id,gen_random_uuid(),product_id,'LOAD-'||n,'Load','ACTIVE',false,attributes
      FROM catalog_variants CROSS JOIN generate_series(1,9999) n WHERE tenant_id=$1 AND id=$2 RETURNING id`,[a.tenantId,a.id]);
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
    assert.equal((await db.query("SELECT count(*) FROM stock_balances WHERE tenant_id=$1",[a.tenantId])).rows[0].count,"10000");
    await db.query("ANALYZE stock_movements"); await db.query("ANALYZE stock_balances");
    for(const [name,sql,values] of [
      ["grid","SELECT variant_id FROM stock_balances WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 ORDER BY variant_id LIMIT 25",args.slice(0,3)],
      ["prefix","SELECT sum(signed_quantity) OVER (ORDER BY version) FROM stock_movements WHERE tenant_id=$1 AND variant_id=$2 AND location_id=$3",[a.tenantId,a.id,locationId]],
    ]) {
      const plan=(await db.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+sql,values)).rows[0]["QUERY PLAN"][0];
      t.diagnostic(name+" "+plan.Plan["Node Type"]+" "+plan["Execution Time"]+"ms, shared hits "+plan.Plan["Shared Hit Blocks"]);
    }
    assert.equal((await a.read().expect(200)).body.items[0].available,"10000");
    const grid=await a.send("get","inventory/balances?branchId="+branchId+"&locationId="+locationId).expect(200);
    assert.equal(grid.body.items.length,25);
    const start=performance.now();
    a.policy.zeroStockVariantIds=[];
    // The full roster exceeds the fixture's approved bound. The server refuses it as a whole.
    await a.create({mode:"FULL",variantIds:undefined}).expect(422);
    const hot=[a.id,...newRows.rows.slice(0,24).map(row=>row.id)];
    const created=await a.create({variantIds:hot}).expect(201);
    const snapshot=performance.now();
    const id=created.body.countId;
    const {lines}=(await a.detail(id).expect(200)).body;
    const hotLine=(await db.query("SELECT id FROM stock_count_lines WHERE count_id=$1 AND variant_id=$2",[id,a.id])).rows[0].id;
    let version=1;
    for(const line of lines) await a.save(id,line.id,{expectedVersion:version++,quantity:line.id===hotLine?"9999":"1"}).expect(200);
    await a.change(id,"submit",{expectedVersion:version++}).expect(200);
    const review=await a.detail(id,a.review).expect(200);
    assert.equal(review.body.review.rows.length,25);
    const posting=performance.now();
    const [posted,other]=await Promise.all([a.approve(id,version,review.headers.etag),b.read()]);
    assert.equal(posted.status,200);
    assert.equal(other.body.items[0].onHand,"0");
    assert.equal((await a.read().expect(200)).body.items[0].onHand,"9999");
    assert.equal((await a.detail(id,a.send).expect(200)).body.movements.length,1);
    assert.equal((await a.send("get",root).expect(200)).body.items.length,1);
    t.diagnostic("Bound refusal plus 25-item snapshot "+(snapshot-start)+" ms, approve plus Tenant B read "+(performance.now()-posting)+" ms");
    const plan=(await db.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT * FROM stock_count_lines WHERE tenant_id=$1 AND count_id=$2 AND round=$3 ORDER BY variant_id",
      [a.tenantId,id,1])).rows[0]["QUERY PLAN"][0];
    t.diagnostic("Count lines "+plan.Plan["Node Type"]+" "+plan["Execution Time"]+" ms");
  });
});
