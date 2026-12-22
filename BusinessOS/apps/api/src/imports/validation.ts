import { isMarketCurrency } from "../market-currency.js";
import { fields, uuidPattern } from "./input.js";
import type { Kind, Mapping, RowStatus } from "./input.js";
import { formulaText } from "./sheet.js";
import type { Sheet } from "./sheet.js";

export type ImportAuthority = {
  skus: ReadonlySet<string>;
  inventoryIds?: ReadonlyMap<string,string>;
  binding?: (sku: string, location: string) => string;
  contactReferences: ReadonlySet<string>;
  locations: ReadonlySet<string>;
  units: ReadonlyMap<string, number>;
  skuQuantityScales: ReadonlyMap<string, number>;
  currency: { code: string; exponent: number } | null;
};
export type ImportIssue = { field: string; code: string; severity: "ERROR" | "WARNING" };
export type PreviewRow = { rowNumber: number; status: RowStatus; values: Record<string, string>; issues: ImportIssue[] };
type SourceCell = Sheet["rows"][number]["cells"][number];

const skuFormat = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const skuKey = (value: string) => value.normalize("NFKC").toUpperCase();
function decimal(value: string, scale: number, positive: boolean) {
  const match = /^(0|[1-9]\d{0,13})(?:\.(\d{1,8}))?$/.exec(value);
  if (!match || !Number.isInteger(scale) || scale < 0 || scale > 8 || (match[2]?.length ?? 0) > scale) return;
  const minor = BigInt(match[1]! + (match[2] ?? "").padEnd(scale, "0"));
  if (!positive || minor > 0n) return minor.toString();
}
function timestamp(value: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString() === (value.length === 20 ? value.replace("Z", ".000Z") : value);
}

export function validatedSourceRows(kind: Kind, sheet: Sheet, mapping: Mapping, authority: ImportAuthority | undefined) {
  const contact = kind === "CUSTOMERS" || kind === "SUPPLIERS";
  const keyField = contact ? "reference" : "sku";
  const unique = new Map<string, number>();
  const parsed = sheet.rows.map(row => {
    const issues: ImportIssue[] = [];
    const add = (field: string, code: string) => issues.push({ field, code, severity: "ERROR" });
    const draft: Record<string, string> = {};
    if (row.cells.length !== sheet.columns.length) add("", "COLUMN_COUNT");
    const phoneColumn = contact ? mapping.find(entry => entry.field === "phone")?.columnIndex : undefined;
    const isFormula = (cell: SourceCell, index: number) => cell.formula || (formulaText(cell.text)
      && !(index === phoneColumn && /^\+[1-9][0-9]{6,14}$/.test(cell.text.trim())));
    if (row.cells.some(isFormula)) add("", "FORMULA_NOT_ALLOWED");
    for (const { field, columnIndex } of mapping) {
      const cell = row.cells[columnIndex];
      if (cell && !isFormula(cell, columnIndex) && cell.text.trim()) draft[field] = cell.text.trim();
    }
    for (const field of fields[kind].required) if (!draft[field]) add(field, "REQUIRED");
    const values: Record<string, string> = {};
    for (const field of ["sku", "parentSku", "name", "unit", "quantity", "effectiveAt"]) {
      if (contact || !draft[field]) continue;
      values[field] = draft[field].slice(0, 120);
    }
    const base = draft[keyField] ? skuKey(draft[keyField]!) : "";
    const key = kind === "OPENING_STOCK" ? JSON.stringify([base, draft.locationRef, draft.effectiveAt]) : base;
    if (base) unique.set(key, (unique.get(key) ?? 0) + 1);
    return { rowNumber: row.number, draft, issues, values, key, base };
  });
  return parsed.map(row => {
    const { draft, issues, values, key, base, rowNumber } = row;
    const add = (field: string, code: string, severity: ImportIssue["severity"] = "ERROR") => issues.push({ field, code, severity });
    if (base && !skuFormat.test(base)) add(keyField, "INVALID_REFERENCE");
    if (base && (unique.get(key) ?? 0) > 1) add(keyField, contact ? "DUPLICATE_REFERENCE" : "DUPLICATE_SKU");
    if (draft.name && draft.name.length > 120) add("name", "TOO_LONG");
    if (!authority) add("", "REFERENCE_UNAVAILABLE");
    if ((kind === "PRODUCTS" || kind === "VARIANTS") && authority?.skus.has(base)) add("sku", "EXISTING_SKU");
    if (kind === "PRODUCTS" && draft.unit && authority && !authority.units.has(draft.unit)) add("unit", "REFERENCE_INVALID");
    if (kind === "VARIANTS" && draft.parentSku && (!skuFormat.test(draft.parentSku)
        || (authority && !authority.skus.has(skuKey(draft.parentSku))))) add("parentSku", "REFERENCE_INVALID");
    if (kind === "OPENING_STOCK") {
      if (base && authority && !authority.skus.has(base)) add("sku", "REFERENCE_INVALID");
      if (draft.locationRef && (!uuidPattern.test(draft.locationRef) || (authority && !authority.locations.has(draft.locationRef)))) add("locationRef", "REFERENCE_INVALID");
      if (authority?.binding && draft.locationRef) values.inventoryBinding = authority.binding(base,draft.locationRef);
      const scale = authority?.skuQuantityScales.get(base);
      if (draft.quantity && (scale === undefined ? authority?.skus.has(base) : !decimal(draft.quantity, scale, true))) add("quantity", "INVALID_QUANTITY");
      if (draft.effectiveAt && !timestamp(draft.effectiveAt)) add("effectiveAt", "INVALID_TIMESTAMP");
    }
    const priceField = kind === "OPENING_STOCK" ? "unitCost" : "unitPrice";
    const configured = authority?.currency;
    const currency = configured && isMarketCurrency(configured.code, configured.exponent) ? configured : null;
    if (draft[priceField]) {
      if (!currency || draft.currency !== currency.code) add("currency", "CURRENCY_MISMATCH");
      else {
        const amount = decimal(draft[priceField]!, currency.exponent, false);
        if (amount === undefined) add(priceField, "INVALID_AMOUNT");
        else { values[priceField + "Minor"] = amount; values.currency = currency.code; }
      }
    } else if (draft.currency && draft.currency !== currency?.code) add("currency", "CURRENCY_MISMATCH");
    if (contact) {
      if (draft.email && (draft.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email))) add("email", "INVALID_EMAIL");
      if (draft.phone && !/^(?:\+[1-9][0-9]{6,14}|[0-9][0-9 ().-]{5,30})$/.test(draft.phone)) add("phone", "INVALID_PHONE");
      if (base && authority?.contactReferences.has(base)) add("reference", "POSSIBLE_MATCH", "WARNING");
    }
    const status = issues.some(issue => issue.severity === "ERROR") ? "REJECTED" : issues.length ? "WARNING" : "ACCEPTED";
    return { preview: { rowNumber, status, values, issues } satisfies PreviewRow, draft };
  });
}

export function validateRows(kind: Kind, sheet: Sheet, mapping: Mapping, authority: ImportAuthority | undefined): PreviewRow[] {
  return validatedSourceRows(kind, sheet, mapping, authority).map(row => row.preview);
}

export function csvLine(values: (number | string)[]) {
  return values.map(value => {
    const text = String(value);
    return '"' + (formulaText(text) ? "'" + text : text).replaceAll('"', '""') + '"';
  }).join(",") + "\r\n";
}
