import { Buffer } from "node:buffer";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";

const hash = bytes => createHash("sha256").update(bytes).digest();
const bytes = value => {
  if (typeof value !== "string" || value.length > 16384 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid fixture bytes");
  return Buffer.from(value, "base64url");
};

// Deliberately narrow decoder for the browser test profile: definite-length ES256 and none attestation.
function decode(data, start = 0) {
  let offset = start;
  function item(depth) {
    if (depth > 8 || offset >= data.length) throw new Error("Invalid fixture CBOR");
    const byte = data.readUInt8(offset++);
    const major = byte >>> 5;
    let value = byte & 31;
    if (value === 24) value = data.readUInt8(offset++);
    else if (value === 25) { value = data.readUInt16BE(offset); offset += 2; }
    else if (value > 25) throw new Error("Unsupported fixture CBOR");
    if (major === 0) return value;
    if (major === 1) return -1 - value;
    if (major === 2 || major === 3) {
      if (offset + value > data.length) throw new Error("Invalid fixture CBOR length");
      const raw = data.subarray(offset, offset += value);
      return major === 2 ? raw : raw.toString("utf8");
    }
    if (major === 5 && value < 16) {
      const result = new Map();
      for (let index = 0; index < value; index++) {
        const key = item(depth + 1);
        if (result.has(key)) throw new Error("Duplicate fixture CBOR key");
        result.set(key, item(depth + 1));
      }
      return result;
    }
    throw new Error("Unsupported fixture CBOR");
  }
  const value = item(0);
  if (offset !== data.length) throw new Error("Trailing fixture CBOR");
  return value;
}

function client(credential, context, type) {
  if (!credential || credential.type !== "public-key" || credential.id !== credential.rawId) return;
  const raw = bytes(credential.response.clientDataJSON);
  const decoded = JSON.parse(raw.toString());
  if (decoded.type === type && decoded.challenge === context.challenge && decoded.origin === context.origin && decoded.crossOrigin !== true) {
    return raw;
  }
}

function authenticator(data, rpId) {
  if (data.length < 37 || !hash(rpId).equals(data.subarray(0, 32)) || (data[32] & 5) !== 5 || (data[32] & 128)) return;
  return { flags: data[32], count: data.readUInt32BE(33) };
}

export const fixturePasskeys = {
  async register(credential, context) {
    try {
      if (!client(credential, context, "webauthn.create")) return;
      const attestation = decode(bytes(credential.response.attestationObject));
      const data = attestation.get("authData");
      const auth = authenticator(data, context.rpId);
      if (attestation.get("fmt") !== "none" || attestation.get("attStmt").size !== 0 || !auth || (auth.flags & 64) === 0) return;
      const length = data.readUInt16BE(53);
      const id = data.subarray(55, 55 + length).toString("base64url");
      if (!length || id !== credential.id) return;
      const key = decode(data, 55 + length);
      if (key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1
          || key.get(-2)?.length !== 32 || key.get(-3)?.length !== 32) return;
      const publicKey = createPublicKey({
        format: "jwk",
        key: { kty: "EC", crv: "P-256", x: key.get(-2).toString("base64url"), y: key.get(-3).toString("base64url") },
      }).export({ type: "spki", format: "der" });
      return { id, publicKey, count: auth.count };
    } catch { return; }
  },
  async verify(credential, context, known) {
    try {
      const input = client(credential, context, "webauthn.get");
      if (!input || credential.id !== known.id) return;
      const data = bytes(credential.response.authenticatorData);
      const auth = authenticator(data, context.rpId);
      if (!auth || data.length !== 37 || (auth.flags & 64) || ((known.count || auth.count) && auth.count <= known.count)) return;
      const publicKey = createPublicKey({ key: known.publicKey, type: "spki", format: "der" });
      return verify("sha256", Buffer.concat([data, hash(input)]), publicKey, bytes(credential.response.signature))
        ? auth.count : undefined;
    } catch { return; }
  },
};

const encoding = value => Buffer.from(value).toString("base64url");
const text = s => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);
const binary = value => Buffer.concat([Buffer.from([0x58, value.length]), value]);
export function fixturePasskey(origin) {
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
