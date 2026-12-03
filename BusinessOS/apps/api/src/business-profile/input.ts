import { UnprocessableEntityException } from "@nestjs/common";
import { invalid } from "../http/contract.js";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?![\s\S])/;
const control = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

export function profileId(value: unknown) {
  if (typeof value !== "string" || !uuid.test(value)) invalid("proposalId");
  return value;
}

function object(value: unknown, fields: readonly string[], optional: readonly string[] = []) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      fields.some(field => !Object.hasOwn(value, field)) || Object.keys(value).some(field => !fields.includes(field) && !optional.includes(field))) invalid("body");
  return value as Record<string, unknown>;
}

export function invalidSettings(field: string): never {
  throw new UnprocessableEntityException({ code: "INVALID_PROFILE_SETTINGS", message: "Check the profile settings.", details: { field } });
}

function text(value: unknown, max: number, field: string) {
  if (typeof value !== "string" || value.length > max * 2 || control.test(value)) invalidSettings(field);
  const result = value.trim().normalize("NFC");
  if (!result || [...result].length > max) invalidSettings(field);
  return result;
}

function nullableText(value: unknown, max: number, field: string) {
  return value === null ? null : text(value, max, field);
}

function address(value: unknown, field: string) {
  const input = object(value, ["countryCode", "region", "city", "line1", "line2", "postalCode"]);
  const countryCode = text(input.countryCode, 2, field + ".countryCode").toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode)) invalidSettings(field + ".countryCode");
  return {
    countryCode, region: text(input.region, 80, field + ".region"), city: text(input.city, 80, field + ".city"),
    line1: text(input.line1, 160, field + ".line1"), line2: nullableText(input.line2, 160, field + ".line2"),
    postalCode: nullableText(input.postalCode, 32, field + ".postalCode"),
  };
}

function profile(value: unknown) {
  const input = object(value, ["tradeName", "legalName", "locale", "timeZone", "legalAddress", "taxPosture",
    "invoicePrefixPreference", "paymentPreference"], ["billingAddress"]);
  let locale: string, timeZone: string;
  const localeInput = text(input.locale, 40, "locale"), timeZoneInput = text(input.timeZone, 80, "timeZone");
  try { [locale] = Intl.getCanonicalLocales(localeInput) as [string]; }
  catch { invalidSettings("locale"); }
  try { timeZone = new Intl.DateTimeFormat("en", { timeZone: timeZoneInput }).resolvedOptions().timeZone; }
  catch { invalidSettings("timeZone"); }
  if (/^[+-]/.test(timeZoneInput)) invalidSettings("timeZone");
  const { taxPosture, paymentPreference } = input;
  if (taxPosture !== "UNDECLARED" && taxPosture !== "REVIEW_REQUESTED") invalidSettings("taxPosture");
  if (paymentPreference !== "UNSET" && paymentPreference !== "CASH_RECORDED" && paymentPreference !== "BANK_TRANSFER_RECORDED") invalidSettings("paymentPreference");
  const invoicePrefixPreference = nullableText(input.invoicePrefixPreference, 12, "invoicePrefixPreference");
  if (invoicePrefixPreference && !/^[A-Za-z0-9_-]+$/.test(invoicePrefixPreference)) invalidSettings("invoicePrefixPreference");
  return {
    tradeName: text(input.tradeName, 120, "tradeName"), legalName: text(input.legalName, 120, "legalName"), locale, timeZone,
    legalAddress: address(input.legalAddress, "legalAddress"),
    billingAddress: input.billingAddress == null ? null : address(input.billingAddress, "billingAddress"),
    taxPosture, paymentPreference, invoicePrefixPreference,
  };
}

function protectedUpdate<T>(input: unknown, parse: (value: unknown) => T) {
  const update = object(input, ["mode"], ["value"]);
  if (update.mode === "REPLACE" && Object.hasOwn(update, "value")) return { mode: "REPLACE" as const, value: parse(update.value) };
  if ((update.mode === "KEEP" || update.mode === "CLEAR") && !Object.hasOwn(update, "value")) return { mode: update.mode };
  invalid("protectedUpdate");
}

function instant(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z(?![\s\S])/.test(value)) invalidSettings("requestedEffectiveAt");
  const date = new Date(value);
  if (!Number.isFinite(+date) || date.toISOString() !== value) invalidSettings("requestedEffectiveAt");
  return value;
}

export function profileProposal(input: unknown) {
  const data = object(input, ["baselineVersion", "requestedEffectiveAt", "profile", "taxRegistration", "bankInstructions"]);
  const { baselineVersion } = data;
  if (baselineVersion !== null && (typeof baselineVersion !== "number" || !Number.isInteger(baselineVersion) || baselineVersion < 1 || baselineVersion > 2147483647)) invalid("baselineVersion");
  return {
    baselineVersion, requestedEffectiveAt: instant(data.requestedEffectiveAt), profile: profile(data.profile),
    taxRegistration: protectedUpdate(data.taxRegistration, value => ({ registrationReference:
      text(object(value, ["registrationReference"]).registrationReference, 64, "taxRegistration") })),
    bankInstructions: protectedUpdate(data.bankInstructions, value => {
      const input = object(value, ["payeeName", "accountReference", "routingReference"]);
      return { payeeName: text(input.payeeName, 80, "payeeName"), accountReference: text(input.accountReference, 64, "accountReference"),
        routingReference: text(input.routingReference, 64, "routingReference") };
    }),
  };
}

type ProfileDecision = { action: "PUBLISH"; reason: "APPROVED" } | { action: "REJECT"; reason: "NEEDS_CORRECTION" } |
  { action: "WITHDRAW"; reason: "WITHDRAWN_BY_MAKER" };

export function profileDecision(input: unknown): ProfileDecision {
  const { action, reason } = object(input, ["action", "reason"]);
  if (action === "PUBLISH" && reason === "APPROVED") return { action, reason };
  if (action === "REJECT" && reason === "NEEDS_CORRECTION") return { action, reason };
  if (action === "WITHDRAW" && reason === "WITHDRAWN_BY_MAKER") return { action, reason };
  invalid("decision");
}
