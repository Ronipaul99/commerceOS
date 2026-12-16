import type { Position } from "./position.js";
export type { Owner, Position } from "./position.js";
import { invalid, PaginationPipe } from "../http/contract.js";
import { identifier, reject } from "../catalog-products/model.js";

export type Unit = { unit: string; scale: number };
export type InventoryFixture = {
  monitor?: import('./monitor-policy.js').MonitorPolicy;
  transfers?: import('./transfer-policy.js').TransferPolicy;
  counts?: import('./count-policy.js').CountPolicy;
  adjustments?: import("./adjustment-policy.js").AdjustmentFixture;
  reservations?: import("./reservation-model.js").ReservationFixture;
  enabled: (tenant: string) => boolean;
  unitFor: (tenant: string, variant: string) => Unit | undefined;
  key: Buffer;
};
export type Command = Position & {
  operation: "OPENING" | "RECEIPT" | "ISSUE" | "ADJUSTMENT";
  expectedVersion: number; reference: string; quantity?: string; reversesId?: string;
};
export type StockItem = { id: string; sku: string; onePiece: boolean; active: boolean };

export function scaled(value: string) {
  const [whole, part = ""] = value.replace(/^-/, "").split(".");
  return BigInt(whole + part.padEnd(8, "0")) * (value.startsWith("-") ? -1n : 1n);
}
export function decimal(value: bigint) {
  const digits = (value < 0n ? -value : value).toString().padStart(9, "0");
  const fraction = digits.slice(-8).replace(/0+$/, "");
  return (value < 0n ? "-" : "") + digits.slice(0,-8) + (fraction ? "." + fraction : "");
}
export function amount(value: unknown, scale: number) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,15})(?:\.[0-9]{1,8})?$/.test(value)
      || (value.split(".")[1]?.length ?? 0) > scale || scaled(value) <= 0n) {
    reject("quantity", "Enter a positive quantity with up to " + scale + " decimal places.");
  }
  return scaled(value);
}
function reference(value: unknown) {
  if (typeof value !== "string" || !/^[A-Z0-9][A-Z0-9._/-]{0,63}$/.test(value.trim().toUpperCase())) invalid("reference");
  return value.trim().toUpperCase();
}
const location = (input: Record<string, unknown>) => ({
  branchId: identifier(input.branchId, "branchId", true), locationId: identifier(input.locationId, "locationId", true),
});
export function parse(input: unknown, adjustment: boolean): Command {
  if (!input || Array.isArray(input) || typeof input !== "object") invalid("body");
  const row = input as Record<string, unknown>;
  const fields = adjustment ? ["reversesId","reasonCode"] : ["operation","quantity"];
  if (Object.keys(row).some(k => ![...fields,"branchId","locationId","variantId","reference","expectedVersion"].includes(k))) invalid("body");
  const { expectedVersion, operation, quantity } = row;
  if (typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) invalid("expectedVersion");
  const base = { ...location(row), expectedVersion, variantId: identifier(row.variantId,"variantId",true), reference: reference(row.reference) };
  if (adjustment) {
    if (row.reasonCode !== "ENTRY_ERROR") invalid("reasonCode");
    return { ...base, operation: "ADJUSTMENT", reversesId: identifier(row.reversesId,"reversesId",true) };
  }
  if (operation !== "ISSUE" && operation !== "OPENING" && operation !== "RECEIPT") invalid("operation");
  if (typeof quantity !== "string") invalid("quantity");
  return { ...base, operation, quantity };
}
export function filters(query: Record<string, unknown>, history: boolean) {
  const { branchId, locationId, variantId, reference: ref, ...page } = query;
  if (!history && ref !== undefined) invalid("reference");
  return { ...location({ branchId, locationId }), variantId: variantId === undefined ? undefined : identifier(variantId,"variantId",true),
    reference: ref === undefined ? undefined : reference(ref), ...new PaginationPipe().transform(page) };
}
