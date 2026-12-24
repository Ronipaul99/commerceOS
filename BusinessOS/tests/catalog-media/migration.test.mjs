import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("M03.03 additive upgrade keeps existing product records", { timeout: 180_000 }, async t => {
  const dirs = (await readdir("packages/database/fixtures/migrations", { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const prefixCount = dirs.indexOf("20261214000200_catalog_media");
  assert.ok(prefixCount > 0);
  assert.equal(dirs[prefixCount - 1], "20261214000100_catalog_products");
  const scratch = await mkdtemp(join(tmpdir(),"businessos-m0303-"));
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
        await migrate(fixture);
        await verifySchema(fixture);
        assert.equal((await db.query("SELECT slug FROM catalog_taxonomy_categories WHERE tenant_id=$1 AND id=$2",[tenantId,categoryId])).rows[0].slug,"prior");
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        assert.equal((await db.query("SELECT count(*)::int AS total FROM catalog_products WHERE media_version=1 AND version=2 AND name='Prior'")).rows[0].total,1);
        assert.equal((await db.query("SELECT count(*)::int AS total FROM catalog_variants WHERE normalized_sku='PRIOR'")).rows[0].total,1);
        await migrate(fixture);
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        t.diagnostic("PostgreSQL " + version + ": upgraded " + (prefixCount) + " to " + dirs.length + " migrations, preserved the existing workspace, Prisma drift check and repeat deploy passed.");
      } finally { await db.end(); }
    }));
  } finally { await rm(scratch,{recursive:true,force:true}); }
});
