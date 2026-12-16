import { invalid } from "../http/contract.js";
import { identifier, reject, text } from "../catalog-products/model.js";

export const max = 9223372036854775807n;
export type Adjustment = { amountMinor: string } | { basisPoints: number };
export type Selection = { branchId?: string; channelCode?: string };

function object(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))) invalid("body");
  return value as Record<string, unknown>;
}

function money(value: unknown, field: string) {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,18})$/.test(value) || BigInt(value) > max) {
    reject(field, "Enter an amount within the supported range.");
  }
  return value;
}

function adjustment(value: unknown): Adjustment | undefined {
  if (value === undefined) return;
  const { amountMinor, basisPoints } = object(value, ["amountMinor", "basisPoints"]);
  if (amountMinor !== undefined && basisPoints === undefined) return { amountMinor: money(amountMinor, "amountMinor") };
  if (amountMinor !== undefined || typeof basisPoints !== "number" || !Number.isInteger(basisPoints)
    || basisPoints < 1 || basisPoints > 10000) reject("discount", "Choose one fixed or percentage discount.");
  return { basisPoints };
}

function selection(value: Record<string, unknown>): Selection {
  const { branchId, channelCode } = value;
  if (channelCode !== undefined && (typeof channelCode !== "string" || !/^[A-Z][A-Z0-9_]{0,31}$/.test(channelCode))) invalid("channelCode");
  return { branchId: branchId === undefined ? undefined : identifier(branchId, "branchId"), channelCode };
}

export function filters(query: Record<string, unknown>, history: boolean) {
  object(query, ["branchId", "channelCode", ...(history ? ["limit", "cursor"] : [])]);
  const { limit = "25", cursor } = query;
  if (typeof limit !== "string" || !/^(?:[1-9]\d?|100)$/.test(limit)) invalid("limit");
  if (cursor !== undefined && (typeof cursor !== "string" || cursor.length > 256)) invalid("cursor");
  return { ...selection(query), limit: Number(limit), cursor };
}

function instant(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10)) {
    reject("validFrom", "Use a valid date and time with an explicit offset.");
  }
  return new Date(value).toISOString();
}

export function schedule(value: unknown) {
  const row = object(value, ["branchId", "channelCode", "validFrom", "validUntil", "saleMinor", "comparisonMinor",
    "taxDisplay", "costMinor", "replacePriceId", "reason"]);
  const { taxDisplay, costMinor } = row;
  if (taxDisplay !== "INCLUSIVE" && taxDisplay !== "EXCLUSIVE" && taxDisplay !== "UNCONFIGURED") invalid("taxDisplay");
  return { ...selection(row), validFrom: row.validFrom === "NOW" ? "NOW" : instant(row.validFrom),
    validUntil: row.validUntil === null ? null : instant(row.validUntil), saleMinor: money(row.saleMinor, "saleMinor"),
    comparisonMinor: row.comparisonMinor === undefined ? null : money(row.comparisonMinor, "comparisonMinor"),
    costMinor: costMinor == null ? costMinor : money(costMinor, "costMinor"), taxDisplay,
    replacePriceId: row.replacePriceId === undefined ? undefined : identifier(row.replacePriceId, "replacePriceId"),
    reason: text(row.reason, "reason", 240) };
}

function proof(value: unknown) {
  if (typeof value !== "string" || !/^(?:[a-f0-9-]{36}\.)?[A-Za-z0-9_-]{43}$/.test(value)) invalid("priorProof");
  return value;
}

export function preview(value: unknown) {
  const row = object(value, ["branchId", "channelCode", "lines", "orderDiscount", "priorProof"]);
  const { branchId, channelCode } = selection(row);
  if (!branchId || !channelCode) invalid("scope");
  if (!Array.isArray(row.lines) || !row.lines.length || row.lines.length > 50) invalid("lines");
  const ids = new Set<string>();
  const lines = row.lines.map(entry => {
    const item = object(entry, ["variantId", "quantity", "discount"]);
    const variantId = identifier(item.variantId, "variantId");
    if (ids.has(variantId)) reject("lines", "Combine quantities for each variant.");
    ids.add(variantId);
    const quantity = item.quantity;
    if (typeof quantity !== "string" || !/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(quantity)
      || !/[1-9]/.test(quantity)) reject("quantity", "Enter a positive quantity with the allowed precision.");
    return { variantId, quantity, discount: adjustment(item.discount) };
  });
  const orderDiscount = adjustment(row.orderDiscount);
  if (orderDiscount && lines.some(line => line.discount)) reject("discount", "Choose either line or order discounts.");
  return { branchId, channelCode, lines, orderDiscount, priorProof: row.priorProof === undefined ? undefined : proof(row.priorProof) };
}

export function override(value: unknown) {
  const row = object(value, ["previewInput", "priorProof", "variantId", "replacementMinor", "reason"]);
  const previewInput = preview(row.previewInput);
  const variantId = identifier(row.variantId, "variantId");
  if (previewInput.orderDiscount || previewInput.priorProof || previewInput.lines.some(line => line.discount)
    || !previewInput.lines.some(line => line.variantId === variantId)) reject("override", "Choose a line in an undiscounted preview.");
  return { previewInput, priorProof: proof(row.priorProof), variantId, replacementMinor: money(row.replacementMinor, "replacementMinor"),
    reason: text(row.reason, "reason", 240) };
}
