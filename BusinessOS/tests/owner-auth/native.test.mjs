import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { createRequire } from "node:module";
import { setTimeout } from "node:timers/promises";
import { URL, URLSearchParams } from "node:url";
import { migrate, pool, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";
import { createSyntheticOwnerApi } from "../../apps/api/dist/owner-auth/synthetic.js";
import { deliverOwnerEmail, scheduleOwnerEmail } from "../../apps/api/dist/owner-auth/delivery.js";
import { fixturePasskeys } from "./webauthn.mjs";

const require = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const request = require("supertest");
const origin = "https://owner.example.test";
const google = "https://identity.example.test";
const path = "/api/v1/auth/";
const hash = value => createHash("sha256").update(value).digest();
const encoding = value => Buffer.from(value).toString("base64url");
const digest = value => hash(value).toString("base64url");
const environment = process.env.NODE_ENV;
process.env.NODE_ENV = "test";

function dbAdapter(db) {
  return { query: (...args) => db.query(...args), async transaction(action) {
    const tx = await db.connect();
    try {
      await tx.query("BEGIN");
      const result = await action(tx);
      await tx.query("COMMIT");
      return result;
    } catch (error) { await tx.query("ROLLBACK"); throw error; }
    finally { tx.release(); }
  } };
}

const text = s => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);
const binary = value => Buffer.concat([Buffer.from([0x58, value.length]), value]);
function testKey() {
  const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const id = randomBytes(32);
  const jwk = key.publicKey.export({ format: "jwk" });
  // COSE EC2/P-256/ES256 key followed by a browser-shaped none attestation.
  const cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21]),
    binary(Buffer.from(jwk.x, "base64url")), Buffer.from([0x22]), binary(Buffer.from(jwk.y, "base64url"))]);
  let counter = 0;
  function authData(rpId, registration) {
    const prefix = Buffer.alloc(37);
    hash(rpId).copy(prefix);
    prefix[32] = registration ? 0x45 : 0x05;
    prefix.writeUInt32BE(registration ? counter : ++counter, 33);
    return prefix;
  }
  return {
    register(options) {
      const { challenge, rp } = options.publicKey;
      const data = Buffer.concat([authData(rp.id, true), Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]);
      const fmt = Buffer.concat([Buffer.from([0xa3]), text("fmt"), text("none"), text("attStmt"), Buffer.from([0xa0]), text("authData"), binary(data)]);
      return { flowId: options.flowId, credential: {
        id: encoding(id), rawId: encoding(id), type: "public-key",
        response: { clientDataJSON: encoding(JSON.stringify({ type: "webauthn.create", challenge, origin })), attestationObject: encoding(fmt) },
      } };
    },
    prove(options, proofOrigin = origin) {
      const { challenge, rpId } = options.publicKey;
      const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: proofOrigin }));
      const data = authData(rpId, false);
      return { flowId: options.flowId, credential: {
        id: encoding(id), rawId: encoding(id), type: "public-key",
        response: { clientDataJSON: encoding(client), authenticatorData: encoding(data),
          signature: encoding(sign("sha256", Buffer.concat([data, hash(client)]), key.privateKey)), userHandle: null },
      } };
    },
  };
}

function browser(api) {
  const jar = new Map();
  const current = () => [...jar.entries()].map(([name, value]) => name + "=" + value).join("; ");
  function send(method, route, body, { csrf, cookies = current(), from = origin, apply = true } = {}) {
    const pending = api[method](path + route).set("Origin", from).set("X-Forwarded-Proto", "https");
    if (cookies) pending.set("Cookie", cookies);
    if (csrf) pending.set("X-CSRF-Token", csrf);
    if (method === "post") pending.type(route === "google/callback" ? "form" : "json").send(body ?? {});
    return pending.then(response => {
      if (apply) for (const entry of response.headers["set-cookie"] ?? []) {
        const [pair] = entry.split(";");
        const index = pair.indexOf("=");
        const name = pair.slice(0, index);
        const value = pair.slice(index + 1);
        if (!value) jar.delete(name); else jar.set(name, value);
        assert.match(entry, /Secure; HttpOnly/);
      }
      return response;
    });
  }
  return { send, current };
}

test("M02.01 native synthetic owner lifecycle and adverse behavior", { timeout: 150_000 }, async (t) => {
  const redisUrl = new URL(process.env.M0201_REDIS_URL ?? "redis://127.0.0.1:6379");
  assert.equal(redisUrl.protocol, "redis:");
  assert.equal(redisUrl.hostname, "127.0.0.1");
  assert.ok(redisUrl.port && !redisUrl.username && !redisUrl.password && !redisUrl.search && !redisUrl.hash);
  const { Queue, Worker } = createRequire(new URL("../../apps/worker/package.json", import.meta.url))("bullmq");
  const connection = { host: "127.0.0.1", port: Number(redisUrl.port), connectTimeout: 1000, maxRetriesPerRequest: 1 };
  const name = "businessos-m0201-" + encoding(randomBytes(8));
  const queue = new Queue(name, { connection });
  queue.on("error", () => {});
  let worker;
  try {
    const redis = await queue.client;
    await redis.ping();
    await withDisposableServer(address => withCluster(address, async (version, provision) => {
      const db = await provision();
      await migrate(db);
      await verifySchema(db);
      const owner = pool(db.migrationUrl);
      const keys = Object.fromEntries(["jwt", "csrf", "otp", "lookup", "sealing"].map(key => [key, randomBytes(32)]));
      const messages = [];
      let now = Date.now();
      const googleCodes = new Map();
      const { app, identity } = await createSyntheticOwnerApi({
        origin, keys, clock: () => new Date(now), database: dbAdapter(owner),
        throttle: async (key, limit, window) => {
          const count = await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
            1, name + ":limit:" + key + ":" + String(Math.floor(now / (window * 1000))), String(window));
          return count <= limit;
        },
        google: {
          origin: google,
          start: ({ state, nonce, challenge }) => {
            const query = new URLSearchParams({ state, nonce, challenge });
            return google + "/authorize?" + query;
          },
          async exchange({ code, nonce, verifier }) {
            const expected = googleCodes.get(code);
            googleCodes.delete(code);
            if (expected?.nonce === nonce && expected?.challenge === digest(verifier)) return expected.identity;
          },
        },
        passkeys: fixturePasskeys,
      });
      worker = new Worker(name, async job => deliverOwnerEmail(identity, job.data.deliveryId, async message => { messages.push(message); }),
        { connection: { ...connection, maxRetriesPerRequest: null } });
      worker.on("error", () => {});
      await worker.waitUntilReady();
      try {
        await app.listen(0, "127.0.0.1");
        const api = request(app.getHttpServer());
        const a = browser(api), b = browser(api), attacker = browser(api);
        const email = "OwnerA@example.test";
        async function getCode(client, intent, addr = email, session) {
          const route = session ? "mfa/enrollment/verify-contact" : "email/start";
          const body = session ? { action: "START" } : intent === "CONFIRM_GOOGLE_EMAIL" ? { intent } : { intent, email: addr };
          const r = await client.send("post", route, body, { csrf: session?.csrfToken });
          assert.equal(r.status, 202, JSON.stringify(r.body));
          assert.equal(r.body.next, "ENTER_CODE");
          const before = messages.length;
          await scheduleOwnerEmail(identity, deliveryId =>
            queue.add("deliver", { deliveryId }, { jobId: "delivery-" + deliveryId, removeOnComplete: true }));
          for (let checks = 0; checks < 100 && messages.length === before; checks++) {
            await setTimeout(20);
          }
          const delivered = messages[before];
          assert.equal(delivered?.address, addr);
          now += 61_000;
          return { challengeId: r.body.challengeId, code: delivered.code };
        }
        async function googleLogin(client, intent, providerIdentity) {
          const start = await client.send("post", "google/start", { intent });
          assert.equal(start.status, 201);
          const { searchParams } = new URL(start.body.authorizationUrl);
          const code = encoding(randomBytes(24));
          googleCodes.set(code, { nonce: searchParams.get("nonce"), challenge: searchParams.get("challenge"), identity: providerIdentity });
          return client.send("post", "google/callback", { state: searchParams.get("state"), code }, { from: google });
        }
        await t.test("register both methods and bind Google contact proof to its browser", async () => {
          const proof = await getCode(a, "REGISTER");
          assert.equal((await attacker.send("post", "email/verify", proof)).status, 401);
          assert.equal((await a.send("post", "email/verify", { ...proof, role: "OWNER" })).status, 400);
          const result = await a.send("post", "email/verify", proof);
          assert.equal(result.status, 200, JSON.stringify(result.body));
          assert.deepEqual(result.body, { next: "ACCOUNT" });
          assert.equal((await a.send("post", "email/verify", proof)).status, 401);
          const other = { subject: "fictional-google-b", email: "OwnerB@example.test", authoritativeEmail: false };
          const callback = await googleLogin(b, "REGISTER", other);
          assert.equal(callback.status, 303);
          assert.equal(callback.headers.location, "/register?step=verify-email");
          assert.equal((await b.send("get", "session")).status, 401);
          const confirmed = await getCode(b, "CONFIRM_GOOGLE_EMAIL", other.email);
          assert.equal((await b.send("post", "email/verify", confirmed)).status, 200);
          const sameContact = await googleLogin(attacker, "REGISTER", { ...other, subject: "other-account", email, authoritativeEmail: true });
          assert.equal(sameContact.headers.location, "/sign-in?result=retry");
          assert.equal((await owner.query("SELECT count(*)::int AS n FROM users")).rows[0].n, 2);
        });

        await t.test("rotate once and invalidate old access and recognized refresh replay", async () => {
          const expired = a.current();
          const status = (await a.send("get", "session")).body;
          assert.equal(status.assurance, "STANDARD");
          assert.equal((await a.send("post", "logout-all", {}, { csrf: status.csrfToken })).status, 403);
          const first = a.send("post", "refresh", {}, { csrf: status.csrfToken, cookies: expired, apply: false });
          const second = a.send("post", "refresh", {}, { csrf: status.csrfToken, cookies: expired, apply: false });
          assert.deepEqual((await Promise.all([first, second])).map(result => result.status).sort(), [204, 401]);
          assert.equal((await a.send("get", "session")).status, 401);
          assert.equal((await b.send("get", "session")).status, 200);
          const proof = await getCode(a, "LOGIN");
          assert.equal((await a.send("post", "email/verify", proof)).status, 200);
        });

        await t.test("verified contact, real ES256 fixture proof, backup enrollment and locked recovery", async () => {
          const primary = testKey(), backup = testKey();
          let session = (await a.send("get", "session")).body;
          assert.equal((await a.send("post", "mfa/enrollment/options", { kind: "PRIMARY" }, { csrf: session.csrfToken })).status, 403);
          const contact = await getCode(a, undefined, email, session);
          assert.equal((await a.send("post", "mfa/enrollment/verify-contact", { action: "VERIFY", ...contact }, { csrf: session.csrfToken })).status, 204);
          const open = (route, body = {}) => a.send("post", route, body, { csrf: session.csrfToken });
          const first = await open("mfa/enrollment/options", { kind: "PRIMARY" });
          assert.equal(first.status, 200);
          assert.equal((await open("mfa/enrollment/verify", primary.register(first.body))).status, 204);
          const wrong = await open("mfa/step-up/options");
          assert.equal((await open("mfa/step-up/verify", primary.prove(wrong.body, google))).status, 401);
          const valid = await open("mfa/step-up/options");
          assert.equal((await open("mfa/step-up/verify", primary.prove(valid.body))).status, 204);
          session = (await a.send("get", "session")).body;
          assert.equal(session.assurance, "ELEVATED");
          const addition = await open("mfa/enrollment/options", { kind: "BACKUP" });
          assert.equal((await open("mfa/enrollment/verify", backup.register(addition.body))).status, 204);
          await owner.query("UPDATE users SET status='RECOVERY_LOCKED' WHERE id=$1", [session.userId]);
          assert.equal((await a.send("get", "session")).status, 401);
          const recover = browser(api);
          const proof = await getCode(recover, "RECOVER");
          const afterEmail = await recover.send("post", "email/verify", proof);
          assert.deepEqual(afterEmail.body, { next: "RECOVERY_PROOF" });
          assert.equal((await recover.send("get", "session")).status, 401);
          const bad = await recover.send("post", "recovery/options", {});
          assert.equal((await recover.send("post", "recovery/verify", primary.prove(bad.body))).status, 401);
          const correct = await recover.send("post", "recovery/options", {});
          assert.equal((await recover.send("post", "recovery/verify", backup.prove(correct.body))).status, 204);
          assert.equal((await recover.send("get", "session")).status, 401);
          assert.equal((await a.send("get", "session")).status, 401);
          const login = await getCode(a, "LOGIN");
          assert.equal((await a.send("post", "email/verify", login)).status, 200);
          const fresh = (await a.send("get", "session")).body;
          assert.equal(fresh.assurance, "STANDARD");
          const revoked = a.current();
          assert.equal((await a.send("post", "logout", {}, { csrf: "invalid" })).status, 403);
          assert.equal((await a.send("post", "logout", {}, { csrf: fresh.csrfToken })).status, 204);
          assert.equal((await a.send("get", "session", undefined, { cookies: revoked })).status, 401);
          assert.equal((await b.send("get", "session")).status, 200);
          t.diagnostic("PostgreSQL " + version + " and a disposable BullMQ email queue");
        });
      } finally { await app.close(); await owner.end(); }
    }));
  } finally {
    if (worker) await worker.close();
    await queue.obliterate({ force: true }).catch(() => {});
    await queue.close();
    if (environment === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = environment;
  }
});
