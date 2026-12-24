import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { invalid } from "../http/contract.js";
import { validateValues } from "../catalog-taxonomy/model.js";
import type { Category } from "../catalog-taxonomy/model.js";

export type ProductStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";
type Value = string | boolean;
export type VariantInput = {
  id: string; sku: string; label: string; barcode: string | null; status: ProductStatus; onePiece: boolean;
  attributes: Record<string, Value>;
};
export type ProductInput = {
  name: string; categoryId: string; description: string | null; brand: string | null; tags: string[]; status: ProductStatus;
  taxonomyRevision: number; variants: VariantInput[];
};
export type ProductDetail = Omit<ProductInput, "taxonomyRevision"> & { id: string; version: number };

const statuses = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const unsafe = /[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

export function reject(field: string, message: string): never {
  throw new UnprocessableEntityException({ code: "VALIDATION_FAILED", message, details: { field } });
}

export function conflict(code: string, message: string): never {
  throw new ConflictException({ code, message });
}

export function identifier(input: unknown, field: string, badRequest = false) {
  if (typeof input !== "string" || input.length !== 36 || !uuid.test(input)) {
    if (badRequest) invalid(field);
    return reject(field, "Choose a valid catalog record.");
  }
  return input;
}

export function text(input: unknown, field: string, maximum: number): string {
  if (typeof input !== "string" || input.length > maximum || unsafe.test(input) || !input.trim()) {
    return reject(field, "Enter plain text within the allowed length.");
  }
  return input.trim().normalize("NFC");
}

const optional = (input: unknown, name: string, max: number) => input === null ? null : text(input, name, max);

function record(value: unknown, field: string, keys?: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || (keys && (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))))) {
    return reject(field, "Provide only the supported fields.");
  }
  return value as Record<string, unknown>;
}

function status(value: unknown) {
  return statuses.find(option => option === value) ?? reject("status", "Choose a supported catalog status.");
}

function variant(input: unknown): VariantInput {
  const value = record(input, "variant", ["id", "sku", "label", "barcode", "status", "onePiece", "attributes"]);
  const rawSku = typeof value.sku === "string" ? value.sku.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/.test(rawSku)) reject("sku", "Use letters, digits, dots, underscores or hyphens for the SKU.");
  if (typeof value.onePiece !== "boolean") reject("onePiece", "Choose whether this is a one-piece variant.");
  const values = record(value.attributes, "attributes");
  const entries = Object.entries(values).sort(([left], [right]) => left.localeCompare(right));
  if (entries.length > 12) reject("attributes", "Use up to twelve attributes per variant.");
  const attributes = Object.fromEntries(entries.map(([key, entry]) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) || key.length > 40 || (typeof entry !== "boolean" && typeof entry !== "string")) {
      return reject("attributes", "Provide supported attribute codes and values.");
    }
    return [key, typeof entry === "string" ? text(entry, "attributes", 500) : entry] as const;
  }));
  return {
    id: identifier(value.id, "variant.id"), sku: rawSku.toUpperCase(), label: text(value.label, "variant.label", 120),
    barcode: optional(value.barcode, "barcode", 48), status: status(value.status), onePiece: value.onePiece, attributes,
  };
}

export function productInput(input: unknown): ProductInput {
  const value = record(input, "product",
    ["name", "categoryId", "description", "brand", "tags", "status", "taxonomyRevision", "variants"]);
  if (!Array.isArray(value.tags) || value.tags.length > 12) reject("tags", "Use up to twelve tags.");
  if (!Array.isArray(value.variants) || !value.variants.length || value.variants.length > 32) {
    reject("variants", "Provide between one and thirty-two variants.");
  }
  if (typeof value.taxonomyRevision !== "number" || !Number.isInteger(value.taxonomyRevision)
    || value.taxonomyRevision < 1 || value.taxonomyRevision > 2147483647) reject("taxonomyRevision", "Reload the category list.");
  const tags = (value.tags as unknown[]).map(entry => text(entry, "tags", 40).toLowerCase());
  const variants = (value.variants as unknown[]).map(variant);
  if (new Set(tags).size !== tags.length) reject("tags", "Use each tag once.");
  if (new Set(variants.map(entry => entry.id)).size !== variants.length) reject("variants", "Use each variant once.");
  if (new Set(variants.map(entry => entry.sku)).size !== variants.length) conflict("SKU_CONFLICT", "Each SKU must be unique in the workspace.");
  return {
    name: text(value.name, "name", 120), categoryId: identifier(value.categoryId, "categoryId"),
    description: optional(value.description, "description", 1000), brand: optional(value.brand, "brand", 80),
    tags, status: status(value.status), taxonomyRevision: value.taxonomyRevision, variants,
  };
}

export function barcodeQuery(query: Record<string, unknown>): string {
  const { code } = query;
  if (Object.keys(query).length !== 1 || typeof code !== "string" || !/^[!-~]{1,48}$/.test(code)) {
    invalid("code");
  }
  return code.toUpperCase();
}

export function listQuery(query: Record<string, unknown>) {
  const { limit = "25", cursor, categoryId, status: filter, q, tag } = query;
  if (Object.keys(query).some(key => !["limit", "cursor", "categoryId", "status", "q", "tag"].includes(key))) invalid("query");
  if (typeof limit !== "string" || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) invalid("limit");
  const filterText = (value: unknown, field: string, maximum: number) => value === undefined ? null : text(value, field, maximum).toLowerCase();
  return {
    limit: Number(limit), cursor: cursor === undefined ? null : identifier(cursor, "cursor", true),
    categoryId: categoryId === undefined ? null : identifier(categoryId, "categoryId", true),
    status: filter === undefined ? null : status(filter), q: filterText(q, "q", 120), tag: filterText(tag, "tag", 40),
  };
}

export function validateVariant(category: Category, value: VariantInput) {
  const issues = validateValues(category, value.attributes);
  const issue = issues.find(issue => value.status === "ACTIVE" || issue.code !== "REQUIRED_ATTRIBUTE");
  if (issue) reject("variants", issue.code === "REQUIRED_ATTRIBUTE"
    ? "Enter required attributes before activating a variant."
    : "Check the variant attributes against the selected category.");
}

export function assertTransition(previous: ProductStatus, next: ProductStatus) {
  if (previous === next || (previous === "DRAFT" && next === "ACTIVE") || (previous === "ACTIVE" && next === "ARCHIVED")) return;
  return conflict("CATALOG_STATUS_CONFLICT", "This catalog status change is unavailable.");
}

export function aliasInput(input: unknown) {
  const value = record(input, "barcodes", ["variantId", "aliases"]);
  if (!Array.isArray(value.aliases) || value.aliases.length > 8) return reject("aliases", "Use up to eight alternate barcodes.");
  const aliases = value.aliases.map((entry: unknown) => {
    const code = text(entry, "aliases", 48);
    if (!/^[!-~]+$/.test(code) || /^AMV-/i.test(code)) {
      reject("aliases", "Use a manufacturer code without spaces or the reserved AMV- prefix.");
    }
    return code;
  }).sort();
  if (new Set(aliases.map(code => code.toUpperCase())).size !== aliases.length) {
    reject("aliases", "Use each alternate barcode once.");
  }
  return { variantId: identifier(value.variantId, "variantId"), aliases };
}
