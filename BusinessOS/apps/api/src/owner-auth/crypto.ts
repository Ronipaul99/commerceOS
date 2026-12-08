import {
  createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual,
} from "node:crypto";

export const randomProof = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest();
export const mac = (key: Buffer, ...values: string[]) =>
  createHmac("sha256", key).update(JSON.stringify(values)).digest();
export const equal = (left: Buffer, right: Buffer) =>
  left.length === right.length && timingSafeEqual(left, right);

export function seal(key: Buffer, purpose: string, value: unknown): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function unseal<T>(key: Buffer, purpose: string, value: Buffer): T {
  const cipher = createDecipheriv("aes-256-gcm", key, value.subarray(0, 12));
  cipher.setAAD(Buffer.from(purpose));
  cipher.setAuthTag(value.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString()) as T;
}

export const ownerKeyId = "m021";
const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT", kid: ownerKeyId })).toString("base64url");
export function accessToken(key: Buffer, claims: AccessClaims): string {
  const message = header + "." + Buffer.from(JSON.stringify(claims)).toString("base64url");
  return message + "." + createHmac("sha256", key).update(message).digest("base64url");
}
export interface AccessClaims {
  iss: string;
  aud: string;
  sub: string;
  sid: string;
  gen: number;
  iat: number;
  exp: number;
}
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const encoded = /^[A-Za-z0-9_-]+$/;

export function readAccess(
  key: Buffer, token: string, issuer: string, audience: string, now: number,
): AccessClaims | undefined {
  const [head, payload, signature, extra] = token.split(".");
  if (head !== header || !payload || !encoded.test(payload) || !signature || signature.length !== 43
      || !encoded.test(signature) || extra !== undefined || token.length > 2048) return;
  const expected = createHmac("sha256", key).update(head + "." + payload).digest("base64url");
  if (!equal(Buffer.from(signature), Buffer.from(expected))) return;
  let claims: AccessClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as AccessClaims;
  } catch { return; }
  if (!claims || claims.iss !== issuer || claims.aud !== audience
      || typeof claims.sub !== "string" || !uuid.test(claims.sub)
      || typeof claims.sid !== "string" || !uuid.test(claims.sid)
      || !Number.isSafeInteger(claims.gen) || claims.gen < 1
      || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)
      || claims.iat > now || claims.exp <= now || claims.exp - claims.iat > 300) return;
  return claims;
}
