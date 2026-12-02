import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { composeOwnerApi } from "../../apps/api/dist/owner-auth/composition.js";
import { OwnerIdentity } from "../../apps/api/dist/owner-auth/service.js";
import { migrate, pool, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";
import { databaseAdapter } from "../workspaces/fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
const origin = "https://dev.amibey.com";
const provider = "https://accounts.google.com";
const prefix = "/api/v1/auth/";

test("Staging owner callback binds the browser and creates only an invited Google session", { timeout: 130_000 }, async () => {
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
    } finally { await app?.close(); await db.end(); }
  }));
});
