import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("SB03 additive upgrade preserves existing data", { timeout: 180_000 }, async t => {
  const dirs = (await readdir("packages/database/fixtures/migrations", { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const prefixCount = dirs.indexOf("20261222000400_supplier_bills");
  assert.ok(prefixCount > 0);
  assert.equal(dirs[prefixCount - 1], "20261222000300_goods_receipts");
  const scratch = await mkdtemp(join(tmpdir(),"businessos-m0404-"));
  try {
    const old = await stageMigrations(join(scratch,"migrations"),prefixCount);
    await withDisposableServer(address => withCluster(address,async (version,provision) => {
      const fixture = await provision();
      await migrate(fixture,old);
      const db = pool(fixture.migrationUrl);
      try {
        const tenantId = randomUUID();
        const sample = "Pre-existing workspace";
        const query = "SELECT id,display_name,status,version FROM tenants WHERE id=$1";
        await db.query("INSERT INTO tenants(id,display_name,status) VALUES($1,$2,'ACTIVE')",[tenantId,sample]);
        const before = (await db.query(query,[tenantId])).rows;
        assert.deepEqual(before.map(row => row.display_name),[sample]);

        const categoryId = randomUUID();
        await db.query("INSERT INTO catalog_taxonomies(tenant_id,revision,presets) VALUES($1,2,'[]')",[tenantId]);
        await db.query("INSERT INTO catalog_taxonomy_categories(tenant_id,id,slug,tree_path,definition) VALUES($1,$2,'prior',$3,'{}')",[tenantId,categoryId,"/"+categoryId]);
        const productId=randomUUID();
        await db.query("INSERT INTO catalog_products(tenant_id,id,category_id,name,tags,status,version) VALUES($1,$2,$3,'Prior','{}','DRAFT',2)",[tenantId,productId,categoryId]);
        await db.query("INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes) VALUES($1,gen_random_uuid(),$2,'PRIOR','Prior','DRAFT',false,'{}')",[tenantId,productId]);
        const branch=randomUUID(),location=randomUUID(),maker=randomUUID(),user=randomUUID();
        await db.query("INSERT INTO users(id,status) VALUES($1,'ACTIVE')",[user]);
        await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'OWNER',now())",
          [maker,tenantId,user]);
        await db.query(`WITH parent AS (INSERT INTO branches(id,tenant_id,code,name,primary_location_id,fulfillment_origin_id)
          VALUES($1,$2,'MAIN','Main',$3,$3) RETURNING tenant_id,id)
          INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind)
          SELECT $3,tenant_id,id,'SHELF','Shelf','IN_STORE' FROM parent`,[branch,tenantId,location]);
        await db.query(`INSERT INTO stock_movements(tenant_id,id,branch_id,location_id,variant_id,sku_snapshot,unit,scale,
          one_piece,operation,signed_quantity,quantity_after,version,source_type,source_id,reference,reason_code,occurred_at,
          membership_id,user_id,request_id,key_digest,fingerprint)
          SELECT $1,gen_random_uuid(),$2,$3,id,normalized_sku,'KG',3,false,'OPENING',5,5,1,'MANUAL','PRIOR','PRIOR',
            'OPENING',now(),$4,$5,gen_random_uuid(),'prior','prior' FROM catalog_variants WHERE tenant_id=$1`,
        [tenantId,branch,location,maker,user]);
        await db.query(`INSERT INTO reservations(tenant_id,id,branch_id,location_id,variant_id,maker_membership_id,
          maker_user_id,source_type,source_id,unit,scale,quantity,state,version,policy_version,ttl_seconds,created_at,
          updated_at,expires_at,next_attempt_at)
          SELECT tenant_id,gen_random_uuid(),branch_id,location_id,variant_id,$1,$2,'SOCIAL',gen_random_uuid(),unit,scale,
            1,'ACTIVE',1,1,3600,stamp,stamp,stamp+interval '1 hour',stamp+interval '1 hour'
          FROM stock_balances CROSS JOIN generate_series(1,3) n
          CROSS JOIN LATERAL (SELECT now()-CASE WHEN n=3 THEN interval '2 hours' ELSE interval '0' END AS stamp) times`,[maker,user]);
        await db.query(`UPDATE reservations SET state='CONSUMED',version=2,allocation_line_id=gen_random_uuid(),
          terminal_reason='CONVERTED',terminal_at=now(),updated_at=now() WHERE id=(SELECT id FROM reservations WHERE expires_at>now() LIMIT 1)`);
        await db.query(`UPDATE reservations SET state='EXPIRED',version=2,terminal_reason='TTL_EXPIRED',
          terminal_at=now(),updated_at=now() WHERE expires_at<=now()`);
        const holds="SELECT * FROM reservations ORDER BY state";
        const commitments=(await db.query(holds)).rows;
        assert.deepEqual(commitments.map(r=>r.state),["ACTIVE","CONSUMED","EXPIRED"]);
        const stock="SELECT b.*,m.operation FROM stock_balances b JOIN stock_movements m ON b.last_movement_id=m.id";
        const prior=(await db.query(stock)).rows;
        assert.equal(prior[0].operation,"OPENING");
        const supplier=randomUUID(),order=randomUUID();
        await db.query("INSERT INTO suppliers VALUES($1,$2,'PRIOR','Prior','prior','Net 30',2,'fixture','ACTIVE',1)",[tenantId,supplier]);
        await db.query("INSERT INTO purchase_orders VALUES($1,$2,$3,$4,1,2)",[tenantId,order,branch,supplier]);
        await db.query("INSERT INTO fixture_tenant VALUES($1,'Tenant A')",[tenantId]);
        await db.query("INSERT INTO fixture_branch(id,tenant_id,code) VALUES($1,$2,'MAIN')",[branch,tenantId]);
        for(const version of [1,2]){
          const event=randomUUID();
          await db.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,
            aggregate_type,aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
            VALUES($1,$2,$3,'purchasing.create',1,'PURCHASE_ORDER',$4,$5,gen_random_uuid(),$4,'{}','purchase-verification')`,
          [event,tenantId,branch,order,version]);
          await db.query(`INSERT INTO po_versions VALUES($1,$2,$3,$4,$5,$6,'digest',$7,$8,'','{}',$9,gen_random_uuid(),now())`,
          [tenantId,order,version,maker,user,randomUUID(),version===1?"CREATE":"APPROVE",version===1?"DRAFT":"APPROVED",event]);
          await db.query(`INSERT INTO po_lines SELECT tenant_id,$2,$3,1,id,'PRIOR','Prior','KG',3,10,0,500,0,'',5000
            FROM catalog_variants WHERE tenant_id=$1`,[tenantId,order,version]);
        }
        const receipt=randomUUID(),line=randomUUID(),movement=randomUUID(),grnEvent=randomUUID(),correlation=randomUUID();
        const reference="GRN/"+line.toUpperCase();
        await db.query(`INSERT INTO stock_movements(tenant_id,id,branch_id,location_id,variant_id,sku_snapshot,unit,scale,
          one_piece,operation,signed_quantity,quantity_after,version,source_type,source_id,reference,reason_code,occurred_at,
          membership_id,user_id,request_id,key_digest,fingerprint)
          SELECT $1,$2,$3,$4,id,normalized_sku,'KG',3,false,'RECEIPT',2,7,2,'MANUAL',$5,$5,
            'RECEIPT',now(),$6,$7,$8,'delivery','delivery' FROM catalog_variants WHERE tenant_id=$1`,
        [tenantId,movement,branch,location,reference,maker,user,correlation]);
        await db.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,
          aggregate_type,aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
          VALUES($1,$2,$3,'purchasing.goods_received',1,'GOODS_RECEIPT',$4,1,$5,$6,$7,'receipt-verification')`,
        [grnEvent,tenantId,branch,receipt,correlation,order,{receiptId:receipt,orderId:order,sequence:1}]);
        await db.query(`WITH delivery AS (
          INSERT INTO goods_receipts VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,2,1,'USD',2,
            'delivery','key','fingerprint','evidence',now(),$11) RETURNING *)
          INSERT INTO receipt_lines SELECT d.tenant_id,$12,d.id,d.order_id,d.branch_id,d.location_id,l.variant_id,
            d.po_version,1,l.sku,l.unit,l.scale,2,2,0,0,l.unit_cost_minor,$13,'line'
          FROM delivery d JOIN po_lines l ON l.tenant_id=d.tenant_id AND l.order_id=d.order_id AND l.version=d.po_version`,
        [tenantId,receipt,order,branch,supplier,location,maker,user,grnEvent,correlation,
          {id:receipt,number:"GRN-1",lines:[{id:line,movementId:movement}]},line,movement]);
        const proof="SELECT g.*,l.received,l.movement_id FROM goods_receipts g JOIN receipt_lines l ON l.tenant_id=g.tenant_id AND l.receipt_id=g.id";
        const priorReceipt=(await db.query(proof)).rows;
        assert.equal(priorReceipt[0].movement_id,movement);
        const delivered=(await db.query(stock)).rows;
        assert.equal(delivered[0].operation,"RECEIPT");
        const history="SELECT * FROM po_versions JOIN po_lines USING(tenant_id,order_id,version) ORDER BY version";
        const priorPO=(await db.query(history)).rows;
        const countTables=await db.query("SELECT to_regclass('supplier_bills') AS table");
        assert.equal(countTables.rows[0].table,null);
        await migrate(fixture);
        await verifySchema(fixture);
        assert.deepEqual((await db.query(history)).rows,priorPO);
        assert.equal((await db.query("SELECT count(*) FROM supplier_bills")).rows[0].count,"0");
        assert.deepEqual((await db.query(stock)).rows,delivered);
        assert.deepEqual((await db.query(proof)).rows,priorReceipt);
        assert.deepEqual((await db.query(holds)).rows,commitments);
        assert.equal((await db.query("SELECT slug FROM catalog_taxonomy_categories WHERE tenant_id=$1 AND id=$2",[tenantId,categoryId])).rows[0].slug,"prior");
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        assert.equal((await db.query("SELECT count(*)::int AS total FROM catalog_products WHERE media_version=1 AND version=2 AND name='Prior'")).rows[0].total,1);
        assert.equal((await db.query("SELECT count(*)::int AS total FROM catalog_variants WHERE normalized_sku='PRIOR'")).rows[0].total,1);
        await migrate(fixture);
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        assert.deepEqual((await db.query(proof)).rows,priorReceipt);
        t.diagnostic("PostgreSQL " + version + ": upgraded " + (prefixCount) + " to " + dirs.length + " migrations, preserved the existing workspace, Prisma drift check and repeat deploy passed.");
      } finally { await db.end(); }
    }));
  } finally { await rm(scratch,{recursive:true,force:true}); }
});
