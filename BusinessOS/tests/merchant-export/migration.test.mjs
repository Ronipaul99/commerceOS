import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("M0211-05: additive migration preserves pre-existing tenant audit exports", { timeout: 170_000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), "businessos-merchant-export-"));
  try {
    await withDisposableServer(address => withCluster(address, async (_version, make) => {
      const fixture = await make(), db = pool(fixture.migrationUrl);
      try {
        const folders = (await readdir(new URL("../../packages/database/fixtures/migrations", import.meta.url), { withFileTypes: true }))
          .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
        const count = folders.indexOf("20261208000500_merchant_export");
        assert.ok(count > 0);
        await migrate(fixture, await stageMigrations(join(temp, "prior"), count));
        const [tenant, other, user, member, identity, session, artifact] = Array.from({ length: 7 }, () => randomUUID());
        await db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A'),($2,'Tenant B')", [tenant, other]);
        await db.query("INSERT INTO users(id,status) VALUES($1,'ACTIVE')", [user]);
        await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'OWNER',now())", [member, tenant, user]);
        await db.query("INSERT INTO user_identities(id,user_id,method,issuer_key,provider_subject) VALUES($1,$2,'GOOGLE','google','synthetic-local')", [identity, user]);
        await db.query("INSERT INTO sessions(id,user_id,identity_id,security_version,idle_expires_at,absolute_expires_at)"
          + " VALUES($1,$2,$3,1,now()+interval '10 minutes',now()+interval '1 hour')", [session, user, identity]);
        await db.query("INSERT INTO audit_exports(tenant_id,id,member_id,user_id,session_id,workspace_revision,idempotency_key,"
          + " filter_digest,row_count,payload,expires_at) VALUES($1,$2,$3,$4,$5,'2.1.1','prior',repeat('0',64),0,decode('0001','hex'),now()+interval '1 minute')",
        [tenant, artifact, member, user, session]);
        const prior = (await db.query("SELECT * FROM audit_exports")).rows;
        await migrate(fixture);
        await migrate(fixture);
        await verifySchema(fixture);
        assert.deepEqual((await db.query("SELECT * FROM audit_exports")).rows, prior);
        assert.equal((await db.query("SELECT count(*)::int AS count FROM report_jobs")).rows[0].count, 0);
        assert.equal((await db.query("SELECT count(*)::int AS count FROM privacy_requests")).rows[0].count, 0);
        await assert.rejects(db.query("INSERT INTO report_jobs(tenant_id,id,requester_membership_id,requester_user_id,requester_session_id,"
          + "workspace_revision,dataset,format,idempotency_key,fingerprint,request_id) VALUES($1,$2,$3,$4,$5,'2.1.1','CATALOG','CSV',"
          + "'foreign',repeat('a',64),$2)", [other, randomUUID(), member, user, session]), { code: "23503" });
      } finally { await db.end(); }
    }));
  } finally { await rm(temp, { recursive: true, force: true }); }
});
