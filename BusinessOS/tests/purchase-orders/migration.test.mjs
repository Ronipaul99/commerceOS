import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("P4 purchase order additive upgrade preserves existing data", { timeout: 180_000 }, async t => {
  const dirs = (await readdir("packages/database/fixtures/migrations", { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const prefixCount = dirs.indexOf("20261222000200_purchase_orders");
  assert.ok(prefixCount > 0);
  assert.equal(dirs[prefixCount - 1], "20261222000100_suppliers");
  const scratch = await mkdtemp(join(tmpdir(),"businessos-m0402-"));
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

        const branchId=randomUUID();
        await db.query(`WITH parent AS (
          INSERT INTO branches(id,tenant_id,code,name,primary_location_id,fulfillment_origin_id)
          VALUES($1,$2,'WEST','Existing branch',$3,$3) RETURNING tenant_id,id)
          INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind)
          SELECT $3,tenant_id,id,'STORE','Store','WAREHOUSE' FROM parent`,[branchId,tenantId,randomUUID()]);
        const branch="SELECT * FROM branches WHERE tenant_id=$1 AND id=$2";
        const existing=(await db.query(branch,[tenantId,branchId])).rows;
        assert.equal(existing.length,1);
        await db.query("INSERT INTO suppliers VALUES($1,$2,'PRIOR','Prior','prior','Net 30',2,'fixture','ACTIVE',1)",[tenantId,randomUUID()]);
        const supplier="SELECT * FROM suppliers WHERE tenant_id=$1";
        const previous=(await db.query(supplier,[tenantId])).rows;
        assert.equal((await db.query("SELECT to_regclass('purchase_orders') AS relation")).rows[0].relation,null);
        await migrate(fixture);
        await verifySchema(fixture);
        await migrate(fixture);
        for (const table of ["purchase_orders","po_lines","po_versions"]) {
          assert.equal((await db.query("SELECT count(*)::int AS total FROM "+table)).rows[0].total,0);
        }
        assert.deepEqual((await db.query(supplier,[tenantId])).rows,previous);
        assert.deepEqual((await db.query(branch,[tenantId,branchId])).rows,existing);
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        t.diagnostic("PostgreSQL " + version + ": upgraded " + (prefixCount) + " to " + dirs.length + " migrations, preserved the existing workspace, Prisma drift check and repeat deploy passed.");
      } finally { await db.end(); }
    }));
  } finally { await rm(scratch,{recursive:true,force:true}); }
});
