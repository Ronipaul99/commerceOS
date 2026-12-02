import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { composeOwnerApi } from "../../apps/api/dist/owner-auth/composition.js";
import { deliverOwnerEmail, scheduleOwnerEmail } from "../../apps/api/dist/owner-auth/delivery.js";
import { OwnerIdentity } from "../../apps/api/dist/owner-auth/service.js";
import { migrate, pool, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";
import { databaseAdapter } from "../workspaces/fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
const origin = "https://dev.amibey.com";
const provider = "https://accounts.google.com";
const prefix = "/api/v1/auth/";

test("Staging owner auth restricts Google and verifies separate password accounts", { timeout: 180_000 }, async () => {
  assert.equal(process.env.M0104_ADMIN_URL, undefined, "Use disposable PostgreSQL");
  process.env.NODE_ENV = "production";
  process.env.BUSINESSOS_STAGE_GOOGLE_AUTH = "1";
  await withDisposableServer(address => withCluster(address, async (_version, provision) => {
    const postgres = await provision();
    await migrate(postgres);
    const db = pool(postgres.migrationUrl);
    const keys = Object.fromEntries(["jwt", "csrf", "otp", "lookup", "sealing"].map(name => [name, randomBytes(32)]));
    let app;
    try {
      const identity = new OwnerIdentity({
        origin, keys, database: databaseAdapter(db), throttle: async () => true,
        stagePasswordEnabled: true,
        passkeys: { register: async () => undefined, verify: async () => undefined },
        google: {
          origin: provider,
          start: ({ state }) => provider + "?state=" + state,
          exchange: async ({ code }) => code === "invited-fixture"
            ? { subject: "local-fixture", email: "invited.fixture@gmail.com", authoritativeEmail: true } : undefined,
        },
      }, "stage-google");
      ({ app } = await composeOwnerApi(identity, "127.0.0.1"));
      await app.listen(0, "127.0.0.1");
      const server = request(app.getHttpServer());
      function get(path, cookies = "") {
        return server.get(prefix + path).set("X-Forwarded-Proto", "https").set("Cookie", cookies);
      }
      function post(path, body, cookies = "", csrf = "") {
        return server.post(prefix + path).set("Origin", origin).set("X-Forwarded-Proto", "https")
          .set("Cookie", cookies).set("X-CSRF-Token", csrf).send(body);
      }
      async function begin(intent) {
        const started = await post("google/start", { intent });
        assert.equal(started.status, 201);
        assert.match(started.headers["set-cookie"][0], /SameSite=Lax/);
        const binding = started.headers["set-cookie"][0].split(";", 1)[0];
        const state = new URL(started.body.authorizationUrl).searchParams.get("state");
        return [state, binding];
      }
      const denied = await begin("REGISTER");
      const bad = await get("google/callback?state=" + denied[0] + "&code=uninvited-fixture", denied[1]);
      assert.equal(bad.status, 303);
      assert.equal(bad.headers.location, "/sign-in?result=retry");
      assert.equal((await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n, 0);
      const [state, binding] = await begin("REGISTER");
      const callback = "google/callback?state=" + state + "&code=invited-fixture";
      assert.equal((await get(callback)).status, 401);
      assert.equal((await get(callback + "&state=" + state, binding)).status, 400);
      const registered = await get(callback, binding);
      assert.equal(registered.status, 303);
      assert.equal(registered.headers.location, "/account");
      const cookies = registered.headers["set-cookie"].filter(value => !value.includes("Max-Age=0"))
        .map(value => value.split(";", 1)[0]).join("; ");
      const current = await get("session", cookies);
      assert.equal(current.status, 200);
      assert.equal(current.body.assurance, "STANDARD");
      assert.equal((await get(callback, binding)).headers.location, "/sign-in?result=retry");
      for (const route of ["email/start", "mfa/enrollment/options", "recovery/options", "logout-all", "google/callback"]) {
        assert.equal((await post(route, {}, cookies, current.body.csrfToken)).status, 404);
      }
      assert.equal((await post("logout", {}, cookies, current.body.csrfToken)).status, 204);
      assert.equal((await get("session", cookies)).status, 401);
      const login = await begin("LOGIN");
      assert.equal((await get("google/callback?state=" + login[0] + "&code=invited-fixture", login[1])).headers.location, "/account");
      assert.equal((await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n, 1);

      const email = "password.fixture@gmail.com";
      const secondEmail = "second.fixture@example.test";
      const originalPassword = "Staging orchard cloud 91";
      const resetPassword = "Staging orchard river 74";
      const secondPassword = "Staging forest trail 87";
      const passwordPurposes = ["PASSWORD_REGISTER", "PASSWORD_RESET"];
      const unrelated = await identity.startEmail("REGISTER", "other.fixture@example.test", "local-fixture");
      const unrelatedDelivery = (await db.query("SELECT id FROM identity_email_deliveries WHERE flow_id=$1", [unrelated.challengeId])).rows[0];
      assert.equal(await deliverOwnerEmail(identity, unrelatedDelivery.id, async () => {}, passwordPurposes), false);
      async function challenge(intent, address = email) {
        const start = await post("password/start", { email: address, intent });
        assert.equal(start.status, 202);
        const binding = start.headers["set-cookie"][0].split(";", 1)[0];
        const challengeId = start.body.challengeId;
        const delivery = (await db.query("SELECT id FROM identity_email_deliveries WHERE flow_id=$1", [challengeId])).rows[0];
        const scheduled = [];
        await scheduleOwnerEmail(identity, async id => { scheduled.push(id); }, passwordPurposes);
        assert.deepEqual(scheduled, [delivery.id]);
        let message;
        assert.equal(await deliverOwnerEmail(identity, delivery.id, async value => { message = value; }, passwordPurposes), true);
        assert.equal(message?.address, address.toLowerCase());
        assert.match(message.code, /^\d{6}$/);
        return { binding, challengeId, code: message.code };
      }
      const blocked = await post("password/start", { email: "invited.fixture@gmail.com", intent: "REGISTER" });
      assert.equal(blocked.status, 202);
      assert.equal((await db.query("SELECT id FROM identity_email_deliveries WHERE flow_id=$1", [blocked.body.challengeId])).rows.length, 0);
      const signup = await challenge("REGISTER");
      const create = { challengeId: signup.challengeId, code: signup.code, password: originalPassword };
      assert.equal((await post("password/finish", create)).status, 401);
      const badCode = signup.code === "000000" ? "111111" : "000000";
      assert.equal((await post("password/finish", { ...create, code: badCode }, signup.binding)).status, 401);
      assert.equal((await post("password/finish", create, signup.binding)).body.next, "ACCOUNT");
      assert.equal((await post("password/finish", create, signup.binding)).status, 401);
      const secondSignup = await challenge("REGISTER", "Second.Fixture@EXAMPLE.TEST");
      const secondCreate = { challengeId: secondSignup.challengeId, code: secondSignup.code, password: secondPassword };
      assert.equal((await post("password/finish", secondCreate, signup.binding)).status, 401);
      const secondAccount = await post("password/finish", secondCreate, secondSignup.binding);
      assert.equal(secondAccount.body.next, "ACCOUNT");
      const secondCookies = secondAccount.headers["set-cookie"].map(line => line.split(";", 1)[0]).join("; ");
      const signedIn = await post("password/login", { email, password: originalPassword });
      assert.equal(signedIn.status, 200);
      const oldCookies = signedIn.headers["set-cookie"].map(line => line.split(";", 1)[0]).join("; ");
      assert.equal((await get("session", oldCookies)).body.assurance, "STANDARD");
      const reset = await challenge("RESET");
      assert.equal((await post("password/finish", { challengeId: reset.challengeId, code: reset.code, password: resetPassword }, reset.binding)).body.next, "SIGN_IN");
      assert.equal((await get("session", oldCookies)).status, 401);
      assert.equal((await post("password/login", { email, password: originalPassword })).status, 401);
      assert.equal((await post("password/login", { email, password: resetPassword })).status, 200);
      assert.equal((await get("session", secondCookies)).status, 200);
      assert.equal((await post("password/login", { email: secondEmail, password: resetPassword })).status, 401);
      assert.equal((await post("password/login", { email: secondEmail, password: secondPassword })).status, 200);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM owner_password_credentials")).rows[0].n, 2);
    } finally { await app?.close(); await db.end(); }
  }));
});
