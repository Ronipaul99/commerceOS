import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("M029-05: additive upgrade keeps pre-existing roles without expiry", { timeout: 170_000 }, async () => {
  const staging = await mkdtemp(join(tmpdir(), "businessos-staff-upgrade-"));
  try {
    await withDisposableServer(address => withCluster(address, async (_version, make) => {
      const fixture = await make();
      const db = pool(fixture.migrationUrl);
      try {
        const migrations = (await readdir(new URL("../../packages/database/fixtures/migrations/", import.meta.url), { withFileTypes: true }))
          .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
        const index = migrations.indexOf("20261208000300_employee_invitations");
        assert.ok(index > 0);
        await migrate(fixture, await stageMigrations(join(staging, "prior"), index));
        const [tenant, owner, staff, ownerMember, staffMember, branch, stock, grant] = Array.from({ length: 8 }, () => randomUUID());
        const tx = await db.connect();
        try {
          await tx.query("BEGIN");
          await tx.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
          await tx.query("INSERT INTO users(id,status) VALUES($1,'ACTIVE'),($2,'ACTIVE')", [owner, staff]);
          await tx.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at)"
            + " VALUES($1,$2,$3,'OWNER',now()),($4,$2,$5,'MEMBER',now())", [ownerMember, tenant, owner, staffMember, staff]);
          await tx.query("INSERT INTO branches(id,tenant_id,code,name,is_default,primary_location_id,fulfillment_origin_id)"
            + " VALUES($1,$2,'A1','A1',true,$3,$3)", [branch, tenant, stock]);
          await tx.query("INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind)"
            + " VALUES($1,$2,$3,'STOCK','Stock','IN_STORE')", [stock, tenant, branch]);
          await tx.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,"
            + "created_by_membership_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)",
          [grant, tenant, staffMember, staff, branch, ownerMember, owner]);
          await tx.query("COMMIT");
        } catch (error) {
          await tx.query("ROLLBACK");
          throw error;
        } finally { tx.release(); }
        assert.equal((await db.query("SELECT to_regclass('public.employees') AS name")).rows[0].name, null);
        await migrate(fixture);
        await migrate(fixture);
        await verifySchema(fixture);
        const row = (await db.query("SELECT id,membership_id,status,expires_at,version FROM role_assignments WHERE tenant_id=$1 AND id=$2",
          [tenant, grant])).rows[0];
        assert.deepEqual(row, { id: grant, membership_id: staffMember, status: "ACTIVE", expires_at: null, version: 1 });
      } finally { await db.end(); }
    }));
  } finally { await rm(staging, { recursive: true, force: true }); }
});
