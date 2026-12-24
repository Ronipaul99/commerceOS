import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import {
  migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer,
} from "../../packages/database/fixtures/cluster.mjs";
import { accessToken } from "../../apps/api/dist/owner-auth/crypto.js";
import { createSyntheticWorkspaceApi } from "../../apps/api/dist/workspaces/synthetic.js";

export function databaseAdapter(db) {
  return {
    query: (...args) => db.query(...args),
    async transaction(action) {
      const tx = await db.connect();
      try {
        await tx.query("BEGIN");
        const result = await action(tx);
        await tx.query("COMMIT");
        return result;
      } catch (error) {
        await tx.query("ROLLBACK");
        throw error;
      } finally {
        tx.release();
      }
    },
  };
}

export async function seedWorkspaceSession(db, identity, key, userId, elevated) {
  const sessionId = randomUUID();
  const identityId = randomUUID();
  const now = Date.now();
  const issued = Math.floor(now / 1000);
  if (!userId) {
    userId = randomUUID();
    await db.query("INSERT INTO users(id,status) VALUES ($1,'ACTIVE')", [userId]);
    await db.query("INSERT INTO user_identities(id,user_id,method,issuer_key,provider_subject) "
      + "VALUES ($1,$2,'GOOGLE','google',$3)", [identityId, userId, "fixture-" + randomUUID()]);
  } else {
    const result = await db.query("SELECT id FROM user_identities WHERE user_id=$1", [userId]);
    assert.equal(result.rows.length, 1);
  }
  const proof = (await db.query("SELECT id FROM user_identities WHERE user_id=$1", [userId])).rows[0].id;
  await db.query("INSERT INTO sessions(id,user_id,identity_id,security_version,idle_expires_at,absolute_expires_at,elevated_until) "
    + "VALUES ($1,$2,$3,1,$4,$5,$6)",
  [sessionId, userId, proof, new Date(now + 900_000), new Date(now + 3_600_000), elevated ? new Date(now + 300_000) : null]);
  const token = accessToken(key, {
    iss: identity.issuer, aud: identity.audience, sub: userId, sid: sessionId, gen: 1, iat: issued, exp: issued + 300,
  });
  return {
    userId, sessionId, token, cookie: "__Host-businessos-session=" + token, csrf: identity.csrf(sessionId, 1),
    principal: { kind: "human", id: userId, identityRef: sessionId },
  };
}

export async function withWorkspaceFixture({ origin, localPasswordEnabled = false, google, supplierAccess, purchasePolicy, receiptPolicy, billPolicy, customerPolicy, customerMergePolicy, enquiryPolicy, quotationPolicy, socialPolicy, bookingPolicy, bookingUpgrade = false, probes = [], testUpgrade = false, branchPolicy, rolePolicy,
  profilePolicy, onboardingPolicy, importPolicy, employeePolicy, auditPolicy, merchantExportPolicy, catalogPolicy, productPolicy, mediaPolicy, pricing, inventory }, run) {
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  try {
    await withDisposableServer(address => withCluster(address, async (version, provision) => {
      const fixture = await provision();
      const db = pool(fixture.migrationUrl);
      const dbPort = databaseAdapter(db);
      let upgradeFiles;
      let app;
      let unavailable = false;
      try {
        if (testUpgrade) {
          upgradeFiles = await mkdtemp(join(tmpdir(), "businessos-m0202-"));
          const folders = (await readdir(new URL("../../packages/database/fixtures/migrations/", import.meta.url), { withFileTypes: true }))
            .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
          const prior = folders.indexOf("20261202000200_workspace_context");
          assert.ok(prior > 0);
          const prefix = await stageMigrations(join(upgradeFiles, "previous"), prior);
          await migrate(fixture, prefix);
          const user = randomUUID();
          await db.query("INSERT INTO users(id,status) VALUES ($1,'ACTIVE')", [user]);
          assert.equal((await db.query("SELECT to_regclass('public.tenants') AS name")).rows[0].name, null);
          await migrate(fixture);
          assert.equal((await db.query("SELECT id FROM users WHERE id=$1", [user])).rows[0].id, user);
          const fresh = await provision();
          await migrate(fresh);
          await verifySchema(fresh);
        } else if (bookingUpgrade) {
          upgradeFiles = await mkdtemp(join(tmpdir(), "businessos-m0410-"));
          const folders = (await readdir(new URL("../../packages/database/fixtures/migrations/", import.meta.url), { withFileTypes: true }))
            .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
          const prior = folders.indexOf("20261223000600_social_bookings");
          assert.ok(prior > 0);
          await migrate(fixture, await stageMigrations(join(upgradeFiles, "previous"), prior));
        } else {
          await migrate(fixture);
        }
        if (!bookingUpgrade) await verifySchema(fixture);
        const keys = Object.fromEntries(["jwt", "csrf", "otp", "lookup", "sealing"].map(name => [name, randomBytes(32)]));
        const ensureAvailable = () => {
          if (unavailable) throw Object.assign(new Error("fixture database offline"), { code: "ECONNREFUSED" });
        };
        const result = await createSyntheticWorkspaceApi({
          origin, keys, localPasswordEnabled, localPasskeysOptional: localPasswordEnabled, throttle: async () => true,
          database: {
            async query(...args) { if (unavailable === true) ensureAvailable(); return dbPort.query(...args); },
            async transaction(...args) { ensureAvailable(); return dbPort.transaction(...args); },
          },
          google: google ?? {
            origin: "https://identity.example.test",
            start: () => { throw new Error("This fixture starts with a verified owner session."); },
            exchange: async () => undefined,
          },
          passkeys: { register: async () => undefined, verify: async () => undefined },
        }, probes, branchPolicy, rolePolicy, profilePolicy, onboardingPolicy, importPolicy, employeePolicy, auditPolicy, merchantExportPolicy,
        catalogPolicy, productPolicy, mediaPolicy, pricing, inventory, supplierAccess, purchasePolicy, receiptPolicy, billPolicy, customerPolicy, customerMergePolicy, enquiryPolicy, quotationPolicy, socialPolicy, bookingPolicy);
        app = result.app;
        await app.listen(0, "127.0.0.1");
        await run({
          app, db, dbPort, identity: result.identity, version, localDatabase: fixture, ensureUnavailable: value => { unavailable = value; },
          session: (user, elevated = true) => seedWorkspaceSession(db, result.identity, keys.jwt, user, elevated),
        });
      } finally {
        try { if (app) await app.close(); }
        finally {
          await db.end();
          if (upgradeFiles) await rm(upgradeFiles, { recursive: true, force: true });
        }
      }
    }));
  } finally {
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
  }
}
