import { HttpException } from "@nestjs/common";
import { invalid } from "../http/contract.js";

export const maxBytes = 4 * 1024 * 1024;
export const maxRows = 10_000;
export const maxColumns = 32;
export const maxCell = 2048;
export const formats = ["CSV", "XLSX"] as const;
export type Format = typeof formats[number];
export const fields = {
  PRODUCTS: { required: ["sku", "name", "unit"], optional: ["description", "unitPrice", "currency"] },
  VARIANTS: { required: ["parentSku", "sku", "name"], optional: ["unitPrice", "currency"] },
  OPENING_STOCK: { required: ["sku", "locationRef", "quantity", "effectiveAt"], optional: ["unitCost", "currency"] },
  CUSTOMERS: { required: ["name"], optional: ["reference", "email", "phone"] },
  SUPPLIERS: { required: ["name"], optional: ["reference", "email", "phone"] },
} as const;
export type Kind = keyof typeof fields;
export type Mapping = { columnIndex: number; field: string }[];
export type Intent = { kind: Kind; format: Format; sizeBytes: number; filename: string; branchReference: string | null };
export const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const integer = /^[1-9][0-9]{0,8}$/;
const attachmentName = /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,95}\.(csv|xlsx)$/iu;
export const statuses = ["ACCEPTED", "WARNING", "REJECTED"] as const;
export type RowStatus = typeof statuses[number];

function object(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).some(key => !allowed.includes(key))) invalid("body");
  return value as Record<string, unknown>;
}
export function kind(value: unknown): Kind {
  if (typeof value !== "string" || !Object.hasOwn(fields, value)) invalid("kind");
  return value as Kind;
}
export function id(value: unknown, field = "id") {
  if (typeof value !== "string" || !uuidPattern.test(value) || value.length !== 36) invalid(field);
  return value;
}
export function intent(value: unknown): Intent {
  const body = object(value, ["kind", "format", "sizeBytes", "filename", "branchReference"]);
  const selected = kind(body.kind);
  const format = body.format;
  if (format !== "CSV" && format !== "XLSX") invalid("format");
  const { filename, sizeBytes } = body;
  if (typeof filename !== "string" || filename.trim() !== filename || !attachmentName.test(filename) || filename.includes("..")
    || !filename.toLowerCase().endsWith("." + format.toLowerCase())) invalid("filename");
  if (typeof sizeBytes !== "number" || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) invalid("sizeBytes");
  if (sizeBytes > maxBytes) throw new HttpException("Upload too large", 413);
  if (selected !== "OPENING_STOCK" && body.branchReference !== undefined) invalid("branchReference");
  return { kind: selected, format, sizeBytes, filename,
    branchReference: selected === "OPENING_STOCK" ? id(body.branchReference, "branchReference") : null };
}
export function preview(value: unknown) {
  const body = object(value, ["importId", "mapping"]);
  if (!Array.isArray(body.mapping) || body.mapping.length === 0 || body.mapping.length > maxColumns) invalid("mapping");
  const result = body.mapping.map((value: unknown) => {
    const item = object(value, ["columnIndex", "field"]);
    if (typeof item.columnIndex !== "number" || !Number.isInteger(item.columnIndex)
      || item.columnIndex < 0 || item.columnIndex >= maxColumns) invalid("columnIndex");
    if (typeof item.field !== "string" || !/^[a-zA-Z]{1,32}$/.test(item.field)) invalid("field");
    return { columnIndex: item.columnIndex, field: item.field };
  }).sort((a, b) => a.columnIndex - b.columnIndex);
  return { id: id(body.importId, "importId"), mapping: result };
}
export function requireMapping(selected: Kind, columns: string[], mapping: Mapping) {
  const { required, optional } = fields[selected];
  const targets: readonly string[] = [...required, ...optional];
  const names = new Set(mapping.map(item => item.field));
  if (names.size !== mapping.length || new Set(mapping.map(item => item.columnIndex)).size !== mapping.length
      || mapping.some(item => item.columnIndex >= columns.length || !targets.includes(item.field))
      || required.some(field => !names.has(field))) {
    throw new HttpException({ code: "VALIDATION_FAILED", message: "Map each required field to a distinct column.",
      details: { field: "mapping" } }, 422);
  }
}
export function match(value: unknown) {
  if (typeof value !== "string" || !/^"[1-9][0-9]{0,8}"$/.test(value)) invalid("If-Match");
  return Number(value.slice(1, -1));
}
export function empty(value: unknown) {
  object(value, []);
}
export function rowQuery(query: Record<string, unknown>) {
  if (Object.keys(query).some(key => !["limit", "cursor", "status"].includes(key))) invalid("query");
  const { limit = "25", cursor, status } = query;
  if (typeof limit !== "string" || !integer.test(limit) || Number(limit) > 100) invalid("limit");
  if (status !== undefined && !statuses.includes(status as RowStatus)) invalid("status");
  if (cursor !== undefined && (typeof cursor !== "string" || cursor.length > 180)) invalid("cursor");
  return { limit: Number(limit), cursor: cursor as string | undefined, status: status as RowStatus | undefined };
}
