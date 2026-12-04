import { invalid } from "../http/contract.js";

export const stepRules = {
  OWNER_BUSINESS: { fields: { tradeName: 120, businessType: ["STOCK_TRACKED_TRADE"] }, optional: ["LEGAL_REGISTRATION"] },
  LEGAL_ADDRESS: { fields: { profileVersion: "version" }, optional: ["ACCOUNTANT_CONTACT"] },
  BRANCH_LOCATIONS: { fields: { branchReference: "uuid", primaryStockLocationId: "uuid", fulfilmentOriginId: "uuid" },
    optional: ["ADDITIONAL_BRANCHES", "BUSINESS_HOURS"] },
  CATALOG_POLICIES: { fields: { catalogPolicyVersion: "version" }, optional: ["MERCHANT_PRESET"] },
  DATA_IMPORT: { fields: { firstSkuId: "uuid", committedImportId: "uuid" },
    optional: ["CATALOG_IMPORT", "CUSTOMER_IMPORT", "SUPPLIER_IMPORT", "MEDIA_IMPORT"] },
  PRICE_TAX_INVOICE: { fields: { pricingPolicyVersion: "version", profileVersion: "version", invoicePolicyVersion: "version" }, optional: [] },
  PAYMENT_COLLECTIONS: { fields: { collectionPolicyVersion: "version" }, optional: ["EXTERNAL_GATEWAY", "SETTLEMENT_ACCOUNT"] },
  FULFILMENT_RETURNS: { fields: { fulfilmentMode: ["DELIVERY", "PICKUP"], dispatchLocationId: "uuid", returnsPolicyVersion: "version" },
    optional: ["COURIER_ADAPTER", "COURIER_SLA"] },
  TEAM_CHANNELS: { fields: { manualSales: "boolean", pos: "boolean" }, optional: ["STAFF_INVITES", "SOCIAL_CHANNEL", "EXTERNAL_CHANNEL"] },
  GO_LIVE_CHECK: { fields: { reviewNote: 240 }, optional: ["PAYMENT_SANDBOX", "NOTIFICATION_TEST"] },
} as const;

export type Step = keyof typeof stepRules;
export const steps = Object.keys(stepRules) as Step[];
export type Draft = Record<string, string | boolean | number>;
export type StepWrite = { action: "SAVE"; draft: Draft } | { action: "SKIP_OPTIONAL"; task: string };
type Rule = number | "uuid" | "version" | "boolean" | readonly string[];
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?![\s\S])/;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("body");
  return value as Record<string, unknown>;
}

export function stepKey(value: string): Step {
  if (!Object.hasOwn(stepRules, value)) invalid("step");
  return value as Step;
}

function field(name: string, rule: Rule, value: unknown): Draft[string] {
  switch (rule) {
    case "boolean": if (typeof value === "boolean") return value; break;
    case "version": if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value; break;
    case "uuid": if (typeof value === "string" && uuid.test(value)) return value; break;
    default:
      if (typeof value !== "string") break;
      if (typeof rule !== "number") {
        if (rule.includes(value)) return value;
        break;
      }
      if (value.length <= rule * 2 && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) {
        const normalized = value.trim().normalize("NFC");
        if (normalized.length && [...normalized].length <= rule) return normalized;
      }
  }
  invalid(name);
}

export function stepWrite(step: Step, value: unknown): StepWrite {
  const input = object(value);
  const { fields, optional } = stepRules[step];
  if (Object.keys(input).length !== 2) invalid("body");
  if (input.action === "SKIP_OPTIONAL" && typeof input.task === "string" && (optional as readonly string[]).includes(input.task)) {
    return { action: input.action, task: input.task };
  }
  if (input.action !== "SAVE") invalid("action");
  const draft = object(input.draft);
  if (Object.keys(draft).some(name => !Object.hasOwn(fields, name))
      || (Object.hasOwn(draft, "firstSkuId") && Object.hasOwn(draft, "committedImportId"))) invalid("draft");
  const normalized: Draft = {};
  for (const [name, rule] of Object.entries(fields)) {
    if (Object.hasOwn(draft, name)) normalized[name] = field(name, rule, draft[name]);
  }
  return { action: input.action, draft: normalized };
}

export function validateBody(value: unknown) {
  if (Object.keys(object(value)).length) invalid("body");
}

export function activationBody(value: unknown) {
  const input = object(value);
  if (Object.keys(input).length !== 2 || input.acknowledgment !== true || typeof input.evidenceVersion !== "string"
      || !/^[a-f0-9]{64}(?![\s\S])/.test(input.evidenceVersion)) invalid("body");
  return input.evidenceVersion;
}

export function onboardingMatch(value: unknown) {
  if (typeof value !== "string" || !/^"(?:0|[1-9][0-9]{0,15})"(?![\s\S])/.test(value)) invalid("If-Match");
  const revision = Number(value.slice(1, -1));
  if (!Number.isSafeInteger(revision)) invalid("If-Match");
  return revision;
}
