import { URL } from "node:url";
import { Buffer } from "node:buffer";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { policies } from "../catalog-products/fixture.mjs";

export const sharp = createRequire(new URL("../../apps/api/package.json", import.meta.url))("sharp");
export const photo = (background = "#234172") => sharp({ create: { width: 1600, height: 800, channels: 3, background } })
  .withMetadata().png().toBuffer();

export const intent = (bytes, alt) => ({ alt, mediaType: "image/png", sizeBytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex") });

export function configuration() {
  const objects = new Map();
  const mediaPolicy = {
    signingKey: randomBytes(32), entitled: policies.productPolicy.entitled,
    scan: async () => "clean",
    storage: {
      async putIfAbsent(key, data) { if (!objects.has(key)) objects.set(key, Buffer.from(data)); },
      async read(key, max) { return objects.get(key)?.subarray(0, max); },
    },
  };
  return { objects, mediaPolicy, ...policies };
}
