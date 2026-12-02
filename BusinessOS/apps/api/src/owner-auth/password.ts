import { randomBytes, scrypt } from "node:crypto";
import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { equal } from "./crypto.js";

const saltSize = 16;
const hashSize = 32;
const missing = randomBytes(saltSize + hashSize);
const weak = new Set(["123456789012345", "passwordpassword", "1234567890123456", "correcthorsebatterystaple"]);
let active = 0;

export function passwordInput(value: unknown, creating = false) {
  if (typeof value !== "string" || Buffer.byteLength(value) > 512 || [...value].length > 128 || /\p{Surrogate}/u.test(value)
      || (creating && ([...value].length < 15 || weak.has(value.toLowerCase())))) {
    throw new BadRequestException({ code: "VALIDATION_FAILED", message: "Use a longer, unique password." });
  }
  return value;
}

async function derive(password: string, salt: Buffer) {
  if (active >= 2) throw new ServiceUnavailableException();
  active += 1;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, hashSize, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
  } finally { active -= 1; }
}

export async function createPasswordVerifier(password: string) {
  const salt = randomBytes(saltSize);
  return Buffer.concat([salt, await derive(password, salt)]);
}

export async function matchesPassword(password: string, verifier: Buffer = missing) {
  const value = verifier.length === saltSize + hashSize ? verifier : missing;
  const matched = equal(await derive(password, value.subarray(0, saltSize)), value.subarray(saltSize));
  return value !== missing && matched;
}
