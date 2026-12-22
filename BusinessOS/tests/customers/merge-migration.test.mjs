import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("CM02 additive upgrade preserves existing data", { timeout: 180_000 }, async t => {
  const dirs = (await readdir("packages/database/fixtures/migrations", { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const prefixCount = dirs.indexOf("20261223000200_customer_merge");
  assert.ok(prefixCount > 0);
  assert.equal(dirs[prefixCount - 1], "20261223000100_customers");
  const scratch = await mkdtemp(join(tmpdir(),"businessos-m0406-"));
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

        assert.equal((await db.query("SELECT to_regclass('customer_merge_links') AS table")).rows[0].table,null);
        await migrate(fixture);
        await verifySchema(fixture);
        assert.equal((await db.query("SELECT count(*) FROM customer_merge_links")).rows[0].count,"0");
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        await migrate(fixture);
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        t.diagnostic("PostgreSQL " + version + ": upgraded " + (prefixCount) + " to " + dirs.length + " migrations, preserved the existing workspace, Prisma drift check and repeat deploy passed.");
      } finally { await db.end(); }
    }));
  } finally { await rm(scratch,{recursive:true,force:true}); }
});
