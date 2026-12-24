import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { composeOwnerApi } from "../../apps/api/dist/owner-auth/composition.js";
import { mac } from "../../apps/api/dist/owner-auth/crypto.js";
import { deliverOwnerEmail, scheduleOwnerEmail } from "../../apps/api/dist/owner-auth/delivery.js";
import { OwnerIdentity } from "../../apps/api/dist/owner-auth/service.js";
import { migrate, pool, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";
import { databaseAdapter } from "../workspaces/fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
const origin = "https://dev.amibey.com";
const provider = "https://accounts.google.com";
const prefix = "/api/v1/auth/";

test("Staging owner auth verifies password accounts and links a password to the same Google account", { timeout: 210_000 }, async () => {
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
        stagePasswordLinkEnabled: true,
        passkeys: { register: async () => undefined, verify: async () => undefined },
        google: {
          origin: provider,
          start: ({ state }) => provider + "?state=" + state,
          exchange: async ({ code }) => code === "invited-fixture"
            ? { subject: "local-fixture", email: "invited.fixture@gmail.com", authoritativeEmail: true }
            : code === "wrong-subject-fixture"
              ? { subject: "different-fixture", email: "invited.fixture@gmail.com", authoritativeEmail: true }
              : code === "password-fixture" ? { subject: "password-method-fixture", email: "password.fixture@gmail.com", authoritativeEmail: true }
              : undefined,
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
      const newLogin = await begin("LOGIN");
      const signupRequired = await get("google/callback?state=" + newLogin[0] + "&code=invited-fixture", newLogin[1]);
      assert.equal(signupRequired.headers.location, "/register?step=google");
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
      const googleLogin = await get("google/callback?state=" + login[0] + "&code=invited-fixture", login[1]);
      assert.equal(googleLogin.headers.location, "/account");
      assert.equal((await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n, 1);
      const signupAgain = await begin("REGISTER");
      const signedInAgain = await get("google/callback?state=" + signupAgain[0] + "&code=invited-fixture", signupAgain[1]);
      assert.equal(signedInAgain.headers.location, "/account");
      assert.equal((await get("session", browserCookies(signedInAgain))).status, 200);
      const mismatchedSignup = await begin("REGISTER");
      assert.equal((await get("google/callback?state=" + mismatchedSignup[0] + "&code=wrong-subject-fixture", mismatchedSignup[1])).headers.location,
        "/sign-in?result=retry");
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
      async function challenge(intent, address = email, priorBinding = "") {
        const start = await post("password/start", { email: address, intent }, priorBinding);
        assert.equal(start.status, 202);
        assert.match(start.headers["set-cookie"][0], /Max-Age=300/);
        const binding = start.headers["set-cookie"][0].split(";", 1)[0];
        if (priorBinding) assert.equal(binding, priorBinding);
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
      for (const address of ["invited.fixture@gmail.com", "missing.fixture@example.test"]) {
        const rejectedReset = await post("password/start", { email: address, intent: "RESET" });
        assert.equal(rejectedReset.status, 202);
        assert.deepEqual(Object.keys(rejectedReset.body).sort(), ["challengeId", "next"]);
        assert.equal((await db.query("SELECT id FROM identity_email_deliveries WHERE flow_id=$1", [rejectedReset.body.challengeId])).rows.length, 0);
      }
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
      const verify = ({ challengeId, code, binding }) => post("password/verify", { challengeId, code }, binding);
      const wrong = secondSignup.code === "000000" ? "111111" : "000000";
      assert.equal((await verify({ ...secondSignup, binding: signup.binding })).status, 401);
      assert.equal((await verify({ ...secondSignup, code: wrong })).status, 401);
      assert.equal((await post("password/verify", secondCreate, secondSignup.binding)).status, 400);
      const verification = await Promise.all([verify(secondSignup), verify(secondSignup)]);
      assert.deepEqual(verification.map(result => result.status).sort(), [200, 401]);
      const verified = verification.find(result => result.status === 200);
      assert.deepEqual(verified.body, { next: "SET_PASSWORD", setupId: secondSignup.challengeId });
      assert.equal((await post("password/finish", secondCreate, secondSignup.binding)).status, 401);
      assert.equal((await get("session", browserCookies(verified))).status, 401);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM owner_password_credentials")).rows[0].n, 1);
      const setupHeader = verified.headers["set-cookie"].find(line => line.startsWith("__Host-businessos-setup="));
      assert.match(setupHeader, /Secure; HttpOnly; SameSite=Strict; Max-Age=300/);
      const proof = setupHeader.split(";", 1)[0];
      const completeBody = { setupId: verified.body.setupId, password: secondPassword };
      const complete = () => post("password/complete", completeBody, browserCookies(verified));
      assert.equal((await post("password/complete", completeBody, secondSignup.binding)).status, 401);
      assert.equal((await post("password/complete", completeBody, signup.binding + "; " + proof)).status, 401);
      assert.equal((await post("password/complete", { ...completeBody, password: "too short" }, browserCookies(verified))).status, 400);
      const registrations = await Promise.all([complete(), complete()]);
      assert.deepEqual(registrations.map(result => result.status).sort(), [200, 401]);
      const secondAccount = registrations.find(result => result.status === 200);
      assert.equal((await complete()).status, 401);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM identity_audit WHERE event='REGISTER'")).rows[0].n, 3);

      const exhausted = await challenge("REGISTER", "exhausted@example.test");
      for (let i = 0; i < 5; i++) {
        assert.equal((await verify({ ...exhausted, code: exhausted.code === "000000" ? "111111" : "000000" })).status, 401);
      }
      assert.equal((await verify(exhausted)).status, 401);
      async function expire(id) {
        await db.query("UPDATE identity_flows SET created_at=clock_timestamp()-interval '7 minutes', "
          + "expires_at=clock_timestamp()-interval '2 minutes' WHERE id=$1", [id]);
      }
      const expiredCode = await challenge("REGISTER", "expired@example.test");
      await expire(expiredCode.challengeId);
      assert.equal((await verify(expiredCode)).status, 401);
      const expiredSetup = await challenge("REGISTER", "expired-setup@example.test");
      const staged = await verify(expiredSetup);
      assert.equal(staged.status, 200);
      await expire(expiredSetup.challengeId);
      assert.equal((await post("password/complete", { ...completeBody, setupId: staged.body.setupId }, browserCookies(staged))).status, 401);
      assert.equal(secondAccount.body.next, "ACCOUNT");
      const secondCookies = secondAccount.headers["set-cookie"].map(line => line.split(";", 1)[0]).join("; ");
      const signedIn = await post("password/login", { email, password: originalPassword });
      assert.equal(signedIn.status, 200);
      const oldCookies = signedIn.headers["set-cookie"].map(line => line.split(";", 1)[0]).join("; ");
      assert.equal((await get("session", oldCookies)).body.assurance, "STANDARD");
      const reset = await challenge("RESET", email, signup.binding);
      assert.equal((await verify(reset)).status, 401);
      assert.equal((await post("password/finish", { challengeId: reset.challengeId, code: reset.code, password: resetPassword }, reset.binding)).body.next, "SIGN_IN");
      assert.equal((await get("session", oldCookies)).status, 401);
      assert.equal((await post("password/login", { email, password: originalPassword })).status, 401);
      assert.equal((await post("password/login", { email, password: resetPassword })).status, 200);
      assert.equal((await get("session", secondCookies)).status, 200);
      assert.equal((await post("password/login", { email: secondEmail, password: resetPassword })).status, 401);
      assert.equal((await post("password/login", { email: secondEmail, password: secondPassword })).status, 200);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM owner_password_credentials")).rows[0].n, 2);
      const { rows: [passkeyFixture] } = await db.query(
        "SELECT user_id FROM user_verified_emails WHERE address_digest=$1", [mac(keys.lookup, secondEmail)],
      );
      await db.query("UPDATE users SET mfa_enrolled_at=now() WHERE id=$1", [passkeyFixture.user_id]);
      const passkeyReset = await post("password/start", { email: secondEmail, intent: "RESET" });
      assert.equal(passkeyReset.status, 202);
      assert.equal((await db.query("SELECT id FROM identity_email_deliveries WHERE flow_id=$1", [passkeyReset.body.challengeId])).rows.length, 0);
      await db.query("UPDATE users SET mfa_enrolled_at=NULL WHERE id=$1", [passkeyFixture.user_id]);

      for (const intent of ["LOGIN", "REGISTER"]) {
        const conflict = await begin(intent);
        const response = await get("google/callback?state=" + conflict[0] + "&code=password-fixture", conflict[1]);
        assert.equal(response.status, 303);
        assert.equal(response.headers.location, "/sign-in?result=existing-account");
        const hintCookie = browserCookies(response);
        assert.match(response.headers["set-cookie"].find(value => value.includes("google-outcome=")), /Secure; HttpOnly; SameSite=Strict; Max-Age=120/);
        assert.equal(hintCookie.includes(email), false);
        assert.equal((await get("session", hintCookie)).status, 401);
        assert.equal((await get("google/outcome")).status, 401);
        assert.equal((await get("google/outcome", hintCookie).set("Origin", "https://other.example.test")).status, 403);
        const hint = await get("google/outcome", hintCookie);
        assert.equal(hint.status, 200);
        assert.deepEqual(hint.body, { email });
        assert.equal(hint.headers["cache-control"], "no-store");
      }
      assert.equal((await db.query("SELECT count(*)::int AS n FROM user_identities WHERE method='GOOGLE'")).rows[0].n, 1);

      function browserCookies(result) {
        return result.headers["set-cookie"].filter(value => !value.includes("Max-Age=0"))
          .map(value => value.split(";", 1)[0]).join("; ");
      }
      const googleCookies = browserCookies(googleLogin);
      const googleSession = await get("session", googleCookies);
      const csrf = googleSession.body.csrfToken;
      const linkStatus = (bound = googleCookies) => get("password/link/status", bound).set("X-CSRF-Token", csrf);
      assert.equal((await post("password/link/start", {})).status, 401);
      assert.equal((await post("password/link/start", {}, googleCookies, "bad-csrf")).status, 403);
      assert.equal((await post("password/link/start", { email }, googleCookies, csrf)).status, 400);
      assert.equal((await linkStatus()).body.state, "AVAILABLE");
      const passwordSession = await get("session", secondCookies);
      assert.equal((await post("password/link/start", {}, secondCookies, passwordSession.body.csrfToken)).status, 401);

      async function beginLink() {
        const started = await post("password/link/start", {}, googleCookies, csrf);
        assert.equal(started.status, 201);
        const authorizationState = new URL(started.body.authorizationUrl).searchParams.get("state");
        return { path: "google/callback?state=" + authorizationState, browser: browserCookies(started) };
      }
      const wrongSubject = await beginLink();
      assert.equal((await get(wrongSubject.path + "&code=wrong-subject-fixture", wrongSubject.browser)).headers.location, "/account?password=retry");
      assert.equal((await db.query("SELECT count(*)::int AS n FROM identity_flows WHERE purpose='PASSWORD_LINK'")).rows[0].n, 0);
      await db.query("UPDATE users SET mfa_enrolled_at=clock_timestamp() WHERE id=$1", [googleSession.body.userId]);
      assert.equal((await linkStatus()).body.state, "UNAVAILABLE");
      assert.equal((await post("password/link/start", {}, googleCookies, csrf)).status, 401);
      await db.query("UPDATE users SET mfa_enrolled_at=NULL WHERE id=$1", [googleSession.body.userId]);
      const link = await beginLink();
      assert.equal((await get(link.path + "&code=invited-fixture")).status, 401);
      const confirmed = await get(link.path + "&code=invited-fixture", link.browser);
      assert.equal(confirmed.headers.location, "/account?password=verify");
      const bound = googleCookies + "; " + browserCookies(confirmed);
      assert.equal((await linkStatus(bound)).body.state, "VERIFY_EMAIL");
      assert.equal((await get(link.path + "&code=invited-fixture", link.browser)).status, 401);
      const delivery = (await db.query("SELECT d.id FROM identity_email_deliveries d JOIN identity_flows f ON f.id=d.flow_id "
        + "WHERE f.purpose='PASSWORD_LINK'")).rows[0];
      let linkEmail;
      assert.equal(await deliverOwnerEmail(identity, delivery.id, async value => { linkEmail = value; }, ["PASSWORD_LINK"]), true);
      assert.equal(linkEmail?.address, "invited.fixture@gmail.com");
      const linkPassword = "Fictional linked password 92";
      const finishLink = { code: linkEmail.code, password: linkPassword };
      assert.equal((await post("password/link/finish", finishLink, googleCookies, csrf)).status, 401);
      assert.equal((await post("password/link/finish", finishLink, secondCookies + "; " + browserCookies(confirmed), passwordSession.body.csrfToken)).status, 401);
      const wrongCode = finishLink.code === "000000" ? "111111" : "000000";
      assert.equal((await post("password/link/finish", { ...finishLink, code: wrongCode }, bound, csrf)).status, 401);
      assert.equal((await db.query("SELECT attempts_left FROM identity_flows WHERE purpose='PASSWORD_LINK'")).rows[0].attempts_left, 4);
      await db.query("UPDATE identity_flows SET created_at=clock_timestamp()-interval '7 minutes', expires_at=clock_timestamp()-interval '2 minutes' "
        + "WHERE purpose='PASSWORD_LINK'");
      assert.equal((await post("password/link/finish", finishLink, bound, csrf)).status, 401);
      await db.query("UPDATE identity_flows SET expires_at=clock_timestamp()+interval '2 minutes' WHERE purpose='PASSWORD_LINK'");
      const race = await Promise.all([post("password/link/finish", finishLink, bound, csrf), post("password/link/finish", finishLink, bound, csrf)]);
      assert.deepEqual(race.map(result => result.status).sort(), [200, 401]);
      assert.equal(race.find(result => result.status === 200).body.next, "SIGN_IN");
      assert.equal((await get("session", googleCookies)).status, 401);
      assert.equal((await post("password/link/finish", finishLink, bound, csrf)).status, 401);
      const linkedLogin = await post("password/login", { email: "invited.fixture@gmail.com", password: linkPassword });
      assert.equal(linkedLogin.status, 200);
      assert.equal((await get("session", browserCookies(linkedLogin))).body.userId, googleSession.body.userId);
      const googleAgain = await begin("LOGIN");
      const freshGoogle = await get("google/callback?state=" + googleAgain[0] + "&code=invited-fixture", googleAgain[1]);
      const freshCookies = browserCookies(freshGoogle);
      const freshSession = await get("session", freshCookies);
      assert.equal(freshSession.body.userId, googleSession.body.userId);
      assert.equal((await get("password/link/status", freshCookies).set("X-CSRF-Token", freshSession.body.csrfToken)).body.state, "UNAVAILABLE");
      assert.equal((await get("session", secondCookies)).body.userId, passwordSession.body.userId);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM identity_audit WHERE event='PASSWORD_LINK'")).rows[0].n, 1);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n, 3);
      identity.options.stagePasswordLinkEnabled = false;
      assert.equal((await get("password/link/status", freshCookies)).status, 404);
    } finally { await app?.close(); await db.end(); }
  }));
});
