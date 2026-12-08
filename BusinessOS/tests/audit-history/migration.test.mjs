import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("M0210-04: additive upgrade preserves existing branch history without seeding synthetic history",
  { timeout: 170_000 }, async () => {
    const directory = await mkdtemp(join(tmpdir(), "businessos-audit-upgrade-"));
    try {
      await withDisposableServer(address => withCluster(address, async (_version, create) => {
        const fixture = await create();
        const db = pool(fixture.migrationUrl);
        try {
          const migrations = (await readdir(new URL("../../packages/database/fixtures/migrations/", import.meta.url), { withFileTypes: true }))
            .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
          const index = migrations.indexOf("20261208000400_audit_history");
          assert.ok(index > 0);
          await migrate(fixture, await stageMigrations(join(directory, "prior"), index));
          const [tenant, user, member, branch, previousEvent] = Array.from({ length: 5 }, () => randomUUID());
          await db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
          await db.query("INSERT INTO users(id,status) VALUES($1,'ACTIVE')", [user]);
          await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'OWNER',now())",
            [member, tenant, user]);
          await db.query("INSERT INTO branch_settings_audit(id,tenant_id,membership_id,user_id,branch_id,resource_id,action,resource_version,request_id)"
            + " VALUES($1,$2,$3,$4,$5,$5,'BRANCH_REMOVED',3,$1::uuid::text)", [previousEvent, tenant, member, user, branch]);
          const existing = () => db.query("SELECT * FROM branch_settings_audit WHERE tenant_id=$1", [tenant]);
          const before = (await existing()).rows;
          await migrate(fixture);
          await migrate(fixture);
          await verifySchema(fixture);
          assert.deepEqual((await existing()).rows, before);
          assert.equal((await db.query("SELECT count(*)::int AS count FROM audit_logs")).rows[0].count, 0);
          assert.equal((await db.query("SELECT count(*)::int AS count FROM audit_exports")).rows[0].count, 0);
        } finally {
          await db.end();
        }
      }));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
