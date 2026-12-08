import { randomUUID } from "node:crypto";
import { mac, seal } from "../../apps/api/dist/owner-auth/crypto.js";

const fixtureAddress = { countryCode: "IN", region: "Fixture region", city: "Fixture city",
  line1: "Fixture premises", line2: null, postalCode: null };
export const profile = name => ({
  baselineVersion: null, requestedEffectiveAt: null,
  profile: { tradeName: name, legalName: name + " Legal", locale: "en-IN", timeZone: "Asia/Kolkata",
    taxPosture: "UNDECLARED", invoicePrefixPreference: null, paymentPreference: "UNSET",
    legalAddress: fixtureAddress, billingAddress: fixtureAddress },
  taxRegistration: { mode: "KEEP" }, bankInstructions: { mode: "KEEP" },
});

export async function verifyContact(fixture, actor, address) {
  await fixture.db.query("INSERT INTO user_verified_emails(id,user_id,address_digest,sealed_address) VALUES($1,$2,$3,$4)",
    [randomUUID(), actor.userId, mac(fixture.identity.keys.lookup, address), seal(fixture.identity.keys.sealing, "verified-email", address)]);
}

export function evidenceFixture() {
  const tenants = new Map();
  const grants = new Map();
  const prerequisites = { CATALOG_POLICIES: "catalogPolicyVersion", PRICE_TAX_INVOICE: "invoicePolicyVersion",
    PAYMENT_COLLECTIONS: "collectionPolicyVersion", FULFILMENT_RETURNS: "returnsPolicyVersion" };
  const options = {
    branchPolicy: async () => ({ canManage: true, branchIds: [] }),
    profilePolicy: async (_tx, _tenant, membership) => {
      const capabilities = grants.get(membership);
      return capabilities ? { capabilities, countryCodes: ["IN"] } : undefined;
    },
    onboardingPolicy: {
      entitled: tenant => tenants.has(tenant),
      evidence: async (_tx, owner, step, draft) => {
        const tenant = tenants.get(owner.tenantId);
        if (tenant.unavailable === step) return { state: "UNAVAILABLE" };
        if (step === "DATA_IMPORT" && draft.committedImportId) return { state: "REJECTED" };
        if (step === "DATA_IMPORT" && tenant.sku !== draft.firstSkuId) return { state: "REJECTED" };
        if (step === "TEAM_CHANNELS" && (draft.manualSales !== true || draft.pos)) return { state: "REJECTED" };
        if (step === "PRICE_TAX_INVOICE" && draft.pricingPolicyVersion !== 1) return { state: "REJECTED" };
        const field = prerequisites[step];
        if (field && draft[field] !== 1) return { state: "REJECTED" };
        return { state: "PASS", version: step + ":fixture:" + tenant.revision };
      },
    },
  };
  return { tenants, grants, options };
}
