import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { test } from "node:test";
import { URL } from "node:url";
import { localGoogle, stagingGoogle } from "../../apps/api/dist/owner-auth/google-stage-provider.js";

const clientId = "123456-stagefixture.apps.googleusercontent.com";
const allowed = "invited.fixture@gmail.com";
const callback = "https://dev.amibey.com/api/v1/auth/google/callback";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { privateKey: differentKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), alg: "RS256", use: "sig", kid: "fixture" };
const proof = () => randomBytes(32).toString("base64url");
const state = proof(), verifier = proof(), nonce = proof();
const input = { code: "test-code", state, verifier, nonce };
const asJson = value => new globalThis.Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });

function token(claims, key) {
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = encode({ alg: "RS256", kid: "fixture" }) + "." + encode({
    iss: "https://accounts.google.com", aud: clientId, sub: "fixture-user",
    nonce, email: allowed, email_verified: true, iat: now, exp: now + 300, ...claims,
  });
  return body + "." + sign("RSA-SHA256", Buffer.from(body), key).toString("base64url");
}

function provider(claims = {}, key = privateKey, local = false) {
  const configured = local ? localGoogle : stagingGoogle;
  return configured(clientId, proof(), allowed, async (url, init) => {
    if (url === "https://www.googleapis.com/oauth2/v3/certs") return asJson({ keys: [jwk] });
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(init.body.get("redirect_uri"), local ? "https://localhost:4443/api/v1/auth/google/callback" : callback);
    assert.equal(init.body.get("code_verifier"), verifier);
    assert.equal(init.body.get("code"), input.code);
    return asJson({ access_token: "fixture", token_type: "Bearer", id_token: token(claims, key) });
  });
}

test("Local Google requires a separate loopback callback and verified allowlisted account", async () => {
  const google = provider({}, privateKey, true);
  const url = new URL(google.start({ state, nonce, challenge: proof() }));
  assert.equal(url.searchParams.get("redirect_uri"), "https://localhost:4443/api/v1/auth/google/callback");
  const signal = new globalThis.AbortController().signal;
  assert.equal((await google.exchange(input, signal)).email, allowed);
  assert.equal(await provider({ email_verified: false }, privateKey, true).exchange(input, signal), undefined);
  assert.equal(await provider({ email: "other.fixture@gmail.com" }, privateKey, true).exchange(input, signal), undefined);
});

test("Google-only staging requests a bound identity and accepts the invited, verified account", async () => {
  const google = provider();
  const url = new URL(google.start({ state, nonce, challenge: proof() }));
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("scope"), "openid email");
  assert.equal(url.searchParams.get("response_mode"), "query");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), callback);
  assert.deepEqual(await google.exchange(input, new globalThis.AbortController().signal), {
    subject: "fixture-user", email: allowed, authoritativeEmail: true,
  });
});

test("Google-only staging rejects non-invited and unverified identities", async () => {
  const signal = new globalThis.AbortController().signal;
  assert.equal(await provider({ email: "other.fixture@gmail.com" }).exchange(input, signal), undefined);
  assert.equal(await provider({ email_verified: false }).exchange(input, signal), undefined);
});

test("Google-only staging rejects an invalid signature, nonce, and audience", async () => {
  const signal = new globalThis.AbortController().signal;
  await assert.rejects(provider({}, differentKey).exchange(input, signal));
  await assert.rejects(provider({ nonce: proof() }).exchange(input, signal));
  await assert.rejects(provider({ aud: "unrelated-client" }).exchange(input, signal));
});
