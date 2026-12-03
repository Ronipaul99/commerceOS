import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { composeOwnerApi } from "../../apps/api/dist/owner-auth/composition.js";
import { accessToken, mac, seal } from "../../apps/api/dist/owner-auth/crypto.js";
import { deliverOwnerEmail } from "../../apps/api/dist/owner-auth/delivery.js";
import { OwnerIdentity } from "../../apps/api/dist/owner-auth/service.js";
import { stagePasskeys } from "../../apps/api/dist/owner-auth/stage-passkeys.js";
import { stageRolePilot } from "../../apps/api/dist/owner-auth/stage-role-pilot.js";
import { stagingRoleFeature } from "../../apps/api/dist/workspaces/staging.js";
import { migrate, pool, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";
import { fixturePasskey } from "../owner-auth/webauthn.mjs";
import { databaseAdapter } from "../workspaces/fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
const origin = "https://dev.amibey.com";
const infra = new URL("../../infra/staging/owner-google/", import.meta.url);

test("Staging role cohort verifies a passkey before assignment and revocation", { timeout: 180_000 }, async () => {
  assert.equal(process.env.M0104_ADMIN_URL, undefined, "Use disposable PostgreSQL");
  process.env.NODE_ENV = "production";
  process.env.BUSINESSOS_STAGE_GOOGLE_AUTH = "1";
  await withDisposableServer(address => withCluster(address, async (_version, provision) => {
    const db = await provision();
    await migrate(db);
    const migrator = pool(db.migrationUrl), runtime = pool(db.runtimeUrl);
    const keys = Object.fromEntries(["jwt", "csrf", "otp", "lookup", "sealing"].map(name => [name, randomBytes(32)]));
    const pilotConfig = { owner: "owner@example.test", staff: "staff@example.test", tenantA: randomUUID(), tenantB: randomUUID() };
    let app;
    try {
      const grants = await readFile(new URL("role-pilot-grants.sql", infra), "utf8");
      assert.match(db.runtimeUser, /^m0104_runtime_[a-f0-9]{12}$/);
      await migrator.query(`GRANT USAGE ON SCHEMA public TO ${db.runtimeUser};
        GRANT SELECT ON users, user_verified_emails, user_identities TO ${db.runtimeUser};
        GRANT SELECT, UPDATE ON sessions TO ${db.runtimeUser};
        GRANT SELECT, INSERT, UPDATE ON session_refresh_credentials TO ${db.runtimeUser};
        GRANT SELECT, INSERT, UPDATE ON identity_flows, identity_email_deliveries TO ${db.runtimeUser};
        GRANT INSERT ON identity_audit TO ${db.runtimeUser};
        ${grants.replaceAll("m0201_runtime", db.runtimeUser)}`);
      const identity = new OwnerIdentity({
        origin, keys, database: databaseAdapter(runtime), throttle: async () => true, stagePasswordEnabled: true,
        stageRolePilot: stageRolePilot(JSON.stringify(pilotConfig), keys.lookup),
        passkeys: stagePasskeys,
        google: { origin: "https://accounts.google.com", start: () => "https://accounts.google.com/", exchange: async () => undefined },
      }, "stage-google");
      async function account(email) {
        const user = randomUUID(), auth = randomUUID(), session = randomUUID(), now = identity.now();
        await migrator.query("INSERT INTO users(id,status) VALUES($1,'ACTIVE')", [user]);
        await migrator.query("INSERT INTO user_verified_emails(id,user_id,address_digest,sealed_address) VALUES($1,$2,$3,$4)",
          [randomUUID(), user, mac(keys.lookup, email), seal(keys.sealing, "verified-email", email)]);
        await migrator.query("INSERT INTO user_identities(id,user_id,method,issuer_key,provider_subject) VALUES($1,$2,'GOOGLE','google',$3)",
          [auth, user, randomUUID()]);
        await migrator.query(`INSERT INTO sessions(id,user_id,identity_id,security_version,idle_expires_at,absolute_expires_at)
          VALUES($1,$2,$3,1,now()+interval '15 minutes',now()+interval '1 hour')`, [session, user, auth]);
        const issued = Math.floor(+now / 1000);
        return { user, session, csrf: identity.csrf(session, 1), cookie: "__Host-businessos-session=" + accessToken(keys.jwt,
          { iss: identity.issuer, aud: identity.audience, sub: user, sid: session, gen: 1, iat: issued, exp: issued + 300 }) };
      }
      const owner = await account(pilotConfig.owner), staff = await account(pilotConfig.staff), outsider = await account("other@example.test");
      const variables = { tenant_a: pilotConfig.tenantA, tenant_b: pilotConfig.tenantB, owner_digest: mac(keys.lookup, pilotConfig.owner).toString("hex"),
        staff_digest: mac(keys.lookup, pilotConfig.staff).toString("hex") };
      const seed = (await readFile(new URL("role-pilot-seed.sql", infra), "utf8")).replace(/:'([a-z_]+)'/g, (_match, name) => {
        assert.match(variables[name], /^[a-f0-9-]+$/);
        return `'${variables[name]}'`;
      });
      const seedDatabase = () => databaseAdapter(migrator).transaction(tx => tx.query(seed));
      await seedDatabase();
      await seedDatabase();
      assert.equal((await migrator.query("SELECT count(*)::int n FROM tenants")).rows[0].n, 2);
      assert.equal((await migrator.query("SELECT count(*)::int n FROM branches")).rows[0].n, 3);
      const unrelatedTenant = randomUUID(), staffForeignMembership = randomUUID();
      await migrator.query("INSERT INTO tenants(id,display_name) VALUES($1,'Outside pilot')", [unrelatedTenant]);
      await migrator.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'OWNER',now())",
        [randomUUID(), unrelatedTenant, owner.user]);
      await migrator.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'MEMBER',now())",
        [staffForeignMembership, pilotConfig.tenantB, staff.user]);
      await assert.rejects(seedDatabase(), /Unexpected role pilot membership/);
      await assert.rejects(runtime.query("INSERT INTO tenants(id,display_name) VALUES(gen_random_uuid(),'Out of scope')"), { code: "42501" });
      await assert.rejects(runtime.query("UPDATE role_templates SET display_name='Changed'"), { code: "42501" });

      ({ app } = await composeOwnerApi(identity, "127.0.0.1", undefined, stagingRoleFeature));
      await app.listen(0, "127.0.0.1");
      const api = request(app.getHttpServer());
      function send(actor, method, path, body, options = {}) {
        const call = api[method]("/api/v1/" + path).set("Cookie", actor.cookie).set("Origin", origin).set("X-Forwarded-Proto", "https")
          .set("X-Workspace-Context-Version", String(options.context ?? 2));
        if (body !== undefined) call.set("X-CSRF-Token", actor.csrf).set("Idempotency-Key", randomUUID()).send(body);
        if (options.match) call.set("If-Match", `"${options.match}"`);
        return call;
      }
      const own = (await send(owner, "get", "me/workspaces").expect(200)).body.items;
      const staffed = (await send(staff, "get", "me/workspaces").expect(200)).body.items;
      assert.deepEqual(own.map(x => x.tenantId).sort(), [pilotConfig.tenantA, pilotConfig.tenantB].sort());
      assert.deepEqual(staffed.map(x => x.tenantId), [pilotConfig.tenantA]);
      await send(outsider, "get", "me/workspaces").expect(403);
      await send(staff, "post", "me/active-context", { membershipId: staffForeignMembership }, { match: 1 }).expect(403);
      await send(owner, "post", "me/active-context", { membershipId: own.find(x => x.tenantId === pilotConfig.tenantA).membershipId }, { match: 1 }).expect(200);
      await send(staff, "post", "me/active-context", { membershipId: staffed[0].membershipId }, { match: 1 }).expect(200);
      await send(owner, "post", "tenants", { displayName: "Not allowed" }).expect(403);
      await send(outsider, "post", "auth/mfa/enrollment/verify-contact", { action: "START" }).expect(403);
      await send(staff, "post", "auth/mfa/enrollment/verify-contact", { action: "START" }).expect(403);
      const contact = await send(owner, "post", "auth/mfa/enrollment/verify-contact", { action: "START" }).expect(202);
      const [delivery] = (await migrator.query("SELECT id FROM identity_email_deliveries WHERE flow_id=$1", [contact.body.challengeId])).rows;
      let code;
      assert.equal(await deliverOwnerEmail(identity, delivery.id, async message => { code = message.code; }, ["VERIFY_ENROLLMENT_CONTACT"]), true);
      const binding = contact.headers["set-cookie"][0].split(";", 1)[0];
      await send({ ...owner, cookie: owner.cookie + "; " + binding }, "post", "auth/mfa/enrollment/verify-contact", {
        action: "VERIFY", challengeId: contact.body.challengeId, code,
      }).expect(204);
      await send(owner, "post", "auth/mfa/enrollment/options", { kind: "BACKUP" }).expect(401);
      const passkey = fixturePasskey(origin);
      const enrollment = await send(owner, "post", "auth/mfa/enrollment/options", { kind: "PRIMARY" }).expect(200);
      await send(owner, "post", "auth/mfa/enrollment/verify", passkey.register(enrollment.body)).expect(204);
      await send(owner, "get", "roles").expect(403);
      const otherOrigin = await send(owner, "post", "auth/mfa/step-up/options", {}).expect(200);
      await send(owner, "post", "auth/mfa/step-up/verify", passkey.prove(otherOrigin.body, "https://other.example.test")).expect(401);
      await send(owner, "post", "auth/mfa/step-up/verify", passkey.prove(otherOrigin.body)).expect(401);
      const challenge = await send(owner, "post", "auth/mfa/step-up/options", {}).expect(200);
      const elevated = await send(owner, "post", "auth/mfa/step-up/verify", passkey.prove(challenge.body)).expect(204);
      await send(owner, "get", "roles").expect(401);
      owner.cookie = elevated.headers["set-cookie"].find(value => value.startsWith("__Host-businessos-session=")).split(";", 1)[0];
      const verified = (await send(owner, "get", "auth/session").expect(200)).body;
      assert.equal(verified.assurance, "ELEVATED");
      owner.csrf = verified.csrfToken;
      const branchPage = (await send(owner, "get", "settings/branches").expect(200)).body;
      const branchId = branchPage.items.find(branch => branch.code === "A1").id;
      await send(owner, "post", "settings/branches", { code: "DENIED", name: "Denied", initialLocation: { code: "MAIN", name: "Main", kind: "WAREHOUSE" } }).expect(403);
      await send(owner, "get", "settings/business-profile").expect(404);
      const grant = { membershipId: staffed[0].membershipId, branchId, roleCode: "CASHIER_SALES", roleRevision: 1,
        maxApprovalQuantity: null, approvalUnitCode: null };
      const assignment = (await send(owner, "post", "role-assignments", grant, { match: 1 }).expect(201)).body;
      const effective = (await send(staff, "get", "me/permissions").expect(200)).body;
      assert.ok(effective.items.length > 0 && effective.items.every(item => item.branchId === branchId));
      await send(owner, "post", `role-assignments/${assignment.id}/revoke`, { reasonCode: "ACCESS_REMOVED" }, { match: 1 }).expect(200);
      assert.deepEqual((await send(staff, "get", "me/permissions").expect(200)).body.items, []);
      await migrator.query("UPDATE sessions SET elevated_until=now()-interval '1 second' WHERE id=$1", [owner.session]);
      await send(owner, "get", "roles").expect(403);
    } finally {
      await app?.close();
      await runtime.end();
      await migrator.end();
    }
  }));
});
