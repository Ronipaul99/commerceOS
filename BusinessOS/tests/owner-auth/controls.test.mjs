import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { accessToken, readAccess, seal, unseal } from "../../apps/api/dist/owner-auth/crypto.js";
import { emailAddress, OwnerIdentity } from "../../apps/api/dist/owner-auth/service.js";

test("synthetic owner access credentials enforce issuer, audience, signature and expiry", () => {
  const key = randomBytes(32);
  const claims = { iss: "https://business.example.test/identity", aud: "synthetic-owner",
    sub: randomUUID(), sid: randomUUID(), gen: 1, iat: 100, exp: 400 };
  const token = accessToken(key, claims);
  assert.deepEqual(readAccess(key, token, claims.iss, claims.aud, 105), claims);
  assert.equal(readAccess(key, token, claims.iss, claims.aud, 400), undefined);
  assert.equal(readAccess(randomBytes(32), token, claims.iss, claims.aud, 105), undefined);
  assert.equal(readAccess(key, token, claims.iss, "worker", 105), undefined);
  assert.equal(readAccess(key, token, "https://other.example.test", claims.aud, 105), undefined);
  assert.equal(readAccess(key, token + ".", claims.iss, claims.aud, 105), undefined);
});

test("synthetic protected data is authenticated and purpose-bound", () => {
  const key = randomBytes(32);
  const message = { address: "fixture@example.test", code: "381097" };
  const sealed = seal(key, "delivery", message);
  assert.equal(sealed.includes(Buffer.from(message.code)), false);
  assert.deepEqual(unseal(key, "delivery", sealed), message);
  assert.throws(() => unseal(key, "contact", sealed));
  assert.throws(() => unseal(randomBytes(32), "delivery", sealed));
  assert.equal(emailAddress("Owner@EXAMPLE.TEST"), "Owner@example.test");
  assert.throws(() => emailAddress("owner@example.test\nother@example.test"));
});

test("owner identity refuses configuration outside the explicit test environment", () => {
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.throws(() => new OwnerIdentity({ origin: "https://business.example.test" }), /isolated test composition/);
  } finally {
    if (prior === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prior;
  }
});
