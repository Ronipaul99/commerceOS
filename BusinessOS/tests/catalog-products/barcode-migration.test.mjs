import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("BC1 preserves legacy barcodes and reserves ambiguous matches without assigning a winner", {timeout: 360_000}, async t => {
  const folders = (await readdir("packages/database/fixtures/migrations")).sort();
  const count = folders.indexOf("20261223000700_catalog_variant_codes");
  assert.ok(count > 0);
  const root = await mkdtemp(join(tmpdir(), "bc01-"));
  try {
    const previous = await stageMigrations(join(root,"migrations"), count);
    await withDisposableServer(address => withCluster(address, async (version, provision) => {
      const fixture = await provision();
      await migrate(fixture, previous);
      const db = pool(fixture.migrationUrl);
      try {
        const tenant = randomUUID(), category = randomUUID(), product = randomUUID();
        await db.query("INSERT INTO tenants(id,display_name,status) VALUES($1,'Tenant A','ACTIVE')",[tenant]);
        await db.query("INSERT INTO catalog_taxonomies VALUES($1,2,'[]')",[tenant]);
        await db.query("INSERT INTO catalog_taxonomy_categories VALUES($1,$2,NULL,'sample','sample','{}')",[tenant,category]);
        await db.query("INSERT INTO catalog_products VALUES($1,$2,$3,'Sample',NULL,NULL,'{}','DRAFT',1)",[tenant,product,category]);
        const labels = [null,"00123","Dup","dup","item0","odd code","Old"];
        for (const [index, label] of labels.entries()) {
          await db.query("INSERT INTO catalog_variants VALUES($1,$2,$3,$4,'Sample',$5,$6,false,'{}')",
            [tenant,randomUUID(),product,"ITEM"+index,label,index===6?"ARCHIVED":"DRAFT"]);
        }
        const audit = await readFile(new URL("./barcode-preflight.sql",import.meta.url),"utf8");
        assert.deepEqual((await db.query(audit)).rows.map(row=>row.review).sort(),
          ["BLANK","DUPLICATE","DUPLICATE","READY","READY","SKU","UNSUPPORTED"]);
        await migrate(fixture);
        await verifySchema(fixture);
        await migrate(fixture);
        assert.deepEqual((await db.query("SELECT barcode FROM catalog_variants ORDER BY normalized_sku")).rows.map(r=>r.barcode),labels);
        const rows = (await db.query("SELECT value,kind,retired_at IS NOT NULL AS retired FROM catalog_variant_codes WHERE kind<>'SKU' ORDER BY normalized_value")).rows;
        assert.deepEqual(rows.map(r=>[r.value,r.kind,r.retired]),[
          ["00123","PRIMARY",false],["DUP","BLOCKED",false],["ODD CODE","BLOCKED",false],["Old","PRIMARY",true]]);
        t.diagnostic("PostgreSQL "+version+" upgraded "+count+" migrations, verified schema and redeployed.");
      } finally { await db.end(); }
    }));
  } finally { await rm(root,{recursive:true,force:true}); }
});
