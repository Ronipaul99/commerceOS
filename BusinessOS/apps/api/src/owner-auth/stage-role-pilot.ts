import { equal, mac, uuid } from "./crypto.js";
import { emailAddress } from "./service.js";
import type { StageRolePilot } from "./types.js";

export function stageRolePilot(raw: string, lookup: Buffer): StageRolePilot {
  const config: unknown = JSON.parse(raw);
  if (!config || typeof config !== "object" || Array.isArray(config) || Object.keys(config).length !== 4) {
    throw new Error("Invalid staging role configuration");
  }
  const { owner, staff, tenantA, tenantB } = config as Record<string, unknown>;
  if (typeof owner !== "string" || typeof staff !== "string" || owner.toLowerCase().trim() === staff.toLowerCase().trim() ||
      typeof tenantA !== "string" || typeof tenantB !== "string" || !uuid.test(tenantA) || !uuid.test(tenantB) || tenantA === tenantB) {
    throw new Error("Invalid staging role configuration");
  }
  const ownerDigest = mac(lookup, emailAddress(owner)), staffDigest = mac(lookup, emailAddress(staff));
  return {
    tenantIds: [tenantA, tenantB],
    async access(tx, userId) {
      const { rows: [record] } = await tx.query<{ address_digest: Buffer }>(
        "SELECT address_digest FROM user_verified_emails WHERE user_id=$1 AND address_digest IN ($2,$3)",
        [userId, ownerDigest, staffDigest]);
      if (!record) return;
      if (equal(record.address_digest, ownerDigest)) return { kind: "OWNER", tenants: [tenantA, tenantB] };
      if (equal(record.address_digest, staffDigest)) return { kind: "MEMBER", tenants: [tenantA] };
    },
  };
}
