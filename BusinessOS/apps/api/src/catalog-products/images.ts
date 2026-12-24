import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import type { PrivateStorage } from "@businessos/file-jobs";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { identifier, reject, text } from "./model.js";

export const maxImages = 12;
const maxInput = 2 * 1024 * 1024;
const pixels = 16_000_000;
export const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

export type MediaPolicy = {
  entitled: (tenantId: string) => boolean;
  signingKey: Buffer;
  storage: PrivateStorage;
  scan: (bytes: Uint8Array, signal: AbortSignal) => Promise<"clean" | "rejected" | "unavailable">;
};

function fields(value: unknown, names: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).length !== names.length || !names.every(name => Object.hasOwn(value, name))) {
    reject("body", "Use the requested image fields only.");
  }
  return value as Record<string, unknown>;
}

export function intent(body: unknown) {
  const { alt, mediaType, sizeBytes, sha256 } = fields(body, ["alt", "mediaType", "sizeBytes", "sha256"]);
  if (mediaType !== "image/jpeg" && mediaType !== "image/png") reject("mediaType", "Choose a JPEG or PNG image.");
  if (typeof sizeBytes !== "number" || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxInput) {
    reject("sizeBytes", "Choose an image up to 2 MiB.");
  }
  if (typeof sha256 !== "string" || sha256.length !== 64 || !/^[0-9a-f]+$/.test(sha256)) reject("sha256", "Check the image file.");
  return { alt: text(alt, "alt", 180), mediaType, sizeBytes, sha256 };
}

export function arrangement(body: unknown) {
  const { items } = fields(body, ["items"]);
  if (!Array.isArray(items) || !items.length || items.length > maxImages) reject("items", "Check the list of images.");
  const seen = new Set<string>();
  return items.map(value => {
    const row = fields(value, ["id", "alt"]);
    const id = identifier(row.id, "id");
    if (seen.has(id)) reject("items", "List each image once.");
    seen.add(id);
    return { id, alt: text(row.alt, "alt", 180) };
  });
}

async function bounded<T>(action: (signal: AbortSignal) => Promise<T>) {
  const signal = AbortSignal.timeout(1500);
  try {
    return await Promise.race([action(signal), new Promise<never>((_, fail) => {
      signal.addEventListener("abort", () => fail(new ServiceUnavailableException()), { once: true });
    })]);
  } catch { throw new ServiceUnavailableException(); }
}

export class ProductImages {
  private running = 0;
  constructor(private readonly policy: MediaPolicy) {}

  async read(key: string, digest: string) {
    const bytes = await bounded(signal => this.policy.storage.read(key, maxInput, signal));
    if (!bytes || hash(bytes) !== digest) throw new ServiceUnavailableException();
    return Buffer.from(bytes);
  }

  async prepare(key: string, bytes: Buffer, mediaType: string) {
    if (this.running >= 4) throw new HttpException("Image processing busy", 429);
    this.running++;
    try {
      const verdict = await bounded(signal => this.policy.scan(Uint8Array.from(bytes), signal));
      if (verdict === "rejected") reject("file", "The image failed the safety scan. Choose another file.");
      if (verdict !== "clean") throw new ServiceUnavailableException();

      const jpeg = mediaType === "image/jpeg";
      const signature = jpeg ? "ffd8ff" : "89504e470d0a1a0a";
      if (!bytes.subarray(0, signature.length / 2).equals(Buffer.from(signature, "hex"))) {
        reject("file", "The image does not match its declared format.");
      }
      let webp: Buffer;
      try {
        const image = sharp(bytes, { limitInputPixels: pixels, failOn: "warning" });
        const metadata = await image.metadata();
        if (metadata.format !== (jpeg ? "jpeg" : "png") || (metadata.pages ?? 1) !== 1) throw new Error();
        // Fresh encode retains pixels only. Apply EXIF orientation before discarding metadata.
        webp = await image.autoOrient().resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82 }).timeout({ seconds: 2 }).toBuffer();
      } catch { return reject("file", "Choose a valid still JPEG or PNG with up to 16 megapixels."); }
      if (webp.length > maxInput) reject("file", "Choose a smaller image.");
      const digest = hash(webp);
      await bounded(signal => this.policy.storage.putIfAbsent(key, webp, signal));
      await this.read(key, digest);
      return digest;
    } finally { this.running--; }
  }
}
