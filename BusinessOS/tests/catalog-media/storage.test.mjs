import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { S3PrivateStorage } from "../../packages/file-jobs/dist/index.js";

test("M03.03 private S3 media size is opt-in and preserves the original file limit", async () => {
  const path = [randomUUID(), randomUUID(), randomUUID()].join("/");
  const bytes = randomBytes(120_000);
  const signal = globalThis.AbortSignal.timeout(3000);
  let puts = 0;
  const parameters = ["https://storage.invalid", "fixture-media", async ({ method, headers }) => {
    if (method === "PUT") {
      assert.equal(headers["if-none-match"], "*");
      assert.equal(headers["x-amz-server-side-encryption"], "AES256");
      puts++;
    }
    return { authorization: "test", date: "date" };
  }, async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(url, "https://storage.invalid/fixture-media/" + path);
    const body = options.method === "GET" ? bytes : null;
    return new globalThis.Response(body, { headers: {
      "content-length": String(body?.length ?? 0), "x-amz-server-side-encryption": "AES256",
    } });
  }];
  const original = new S3PrivateStorage(...parameters);
  await assert.rejects(original.putIfAbsent(path, bytes, signal), { code: "UNAVAILABLE" });
  assert.throws(() => new S3PrivateStorage(...parameters, 2097153), { code: "UNAVAILABLE" });
  const media = new S3PrivateStorage(...parameters, 2097152);
  await media.putIfAbsent(path, bytes, signal);
  assert.equal(puts, 1);
  assert.deepEqual(await media.read(path, 2097152, signal), Uint8Array.from(bytes));
  await assert.rejects(media.read(path, 100_000, signal), { code: "UNAVAILABLE" });
});
