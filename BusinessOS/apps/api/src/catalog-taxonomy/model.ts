import { HttpException } from "@nestjs/common";

const kinds = ["TEXT", "DECIMAL", "BOOLEAN", "CHOICE"] as const;
type Kind = typeof kinds[number];
type Translation = { locale: string; label: string };
type Attribute = { key: string; label: string; translations: Translation[]; type: Kind; required: boolean; unit: string | null; options: string[] };
type Preset = { id: string; label: string; attributes: Attribute[] };
export type Category = { id: string; parentId: string | null; slug: string; label: string; translations: Translation[]; attributes: Attribute[] };
export type Taxonomy = { categories: Category[]; presets: Preset[] };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const scopeKeys = new Set(["tenant", "tenantid", "branch", "branchid", "xtenant", "xtenantid", "xbranch", "xbranchid"]);
const unsafe = /[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

function reject(field: string, message: string): never {
  throw new HttpException({ code: "VALIDATION_FAILED", message, details: { field } }, 422);
}

function object(value: unknown, field: string, keys?: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return reject(field, "Enter a valid record.");
  if (keys && (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)))) {
    return reject(field, "Provide only the supported fields.");
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, field: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) return reject(field, "Use a list of up to " + max + " entries.");
  return value as unknown[];
}

function plain(value: unknown, field: string, length: number): string {
  if (typeof value !== "string" || unsafe.test(value) || !value.trim() || value.length > length) {
    return reject(field, "Enter plain text of up to " + length + " characters.");
  }
  return value.trim().normalize("NFC");
}

function match(value: unknown, field: string, pattern: RegExp, max: number) {
  if (typeof value !== "string" || value.length > max || unsafe.test(value) || !pattern.test(value)) {
    return reject(field, "Enter a valid identifier.");
  }
  return value;
}

function unique(values: string[], field: string, message: string) {
  if (new Set(values).size !== values.length) reject(field, message);
}

function translations(input: unknown): Translation[] {
  const parsed = list(input, "translations", 8).map(item => {
    const { locale, label } = object(item, "translation", ["locale", "label"]);
    const tag = match(locale, "locale", /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/, 35);
    try { return { locale: Intl.getCanonicalLocales(tag)[0]!, label: plain(label, "translation.label", 120) }; }
    catch (error) {
      if (error instanceof RangeError) return reject("locale", "Enter a supported language tag such as en-IN.");
      throw error;
    }
  });
  unique(parsed.map(item => item.locale), "translations", "Use each language tag once.");
  return parsed;
}

function attributes(input: unknown): Attribute[] {
  const parsed = list(input, "attributes", 12).map(item => {
    const row = object(item, "attribute", ["key", "label", "translations", "type", "required", "unit", "options"]);
    const type = kinds.find(kind => kind === row.type);
    if (!type || typeof row.required !== "boolean") return reject("attributes", "Choose a supported attribute type and required setting.");
    const options = list(row.options, "options", 16).map(value => plain(value, "option", 80));
    unique(options, "options", "Use each choice once.");
    if ((type === "CHOICE") !== Boolean(options.length)) {
      return reject("options", "Provide choices only for a Choice attribute.");
    }
    if (row.unit !== null && type !== "DECIMAL") return reject("unit", "Use a unit with a Decimal attribute.");
    const key = match(row.key, "attribute.key", slug, 40);
    if (scopeKeys.has(key.replaceAll("-", ""))) return reject("attribute.key", "Choose a code that does not identify a workspace or branch.");
    return { key, label: plain(row.label, "attribute.label", 120),
      translations: translations(row.translations), type, required: row.required,
      unit: row.unit === null ? null : plain(row.unit, "unit", 24), options };
  });
  unique(parsed.map(item => item.key), "attributes", "Use each attribute code once in a category or preset.");
  return parsed;
}

export function readTaxonomy(input: unknown): Taxonomy {
  const body = object(input, "body", ["categories", "presets"]);
  const categories = list(body.categories, "categories", 60).map(item => {
    const row = object(item, "category", ["id", "parentId", "slug", "label", "translations", "attributes"]);
    return { id: match(row.id, "category.id", uuid, 36), parentId: row.parentId === null ? null : match(row.parentId, "category.parentId", uuid, 36),
      slug: match(row.slug, "category.slug", slug, 64), label: plain(row.label, "category.label", 120),
      translations: translations(row.translations), attributes: attributes(row.attributes) };
  });
  const presets = list(body.presets, "presets", 20).map(item => {
    const row = object(item, "preset", ["id", "label", "attributes"]);
    return { id: match(row.id, "preset.id", uuid, 36), label: plain(row.label, "preset.label", 120), attributes: attributes(row.attributes) };
  });
  unique(categories.map(item => item.id), "categories", "Use each category ID once.");
  unique(categories.map(item => item.slug), "categories", "Use each category code once.");
  unique(presets.map(item => item.id), "presets", "Use each preset ID once.");
  if (Buffer.byteLength(JSON.stringify({ categories, presets })) > 80_000) {
    return reject("body", "The taxonomy is too large. Shorten labels or reduce optional translations and presets.");
  }
  return { categories, presets };
}

export function categoryPaths(categories: Category[]) {
  const byId = new Map(categories.map(category => [category.id, category]));
  return categories.map(category => {
    const path = [category.id];
    let parent = category.parentId;
    while (parent !== null) {
      if (path.includes(parent)) return reject("category.parentId", "A category cannot be its own ancestor.");
      const entry = byId.get(parent);
      if (!entry) return reject("category.parentId", "Choose a parent from this taxonomy.");
      if (path.length === 8) return reject("category.parentId", "Use up to eight levels of categories.");
      path.unshift(parent);
      parent = entry.parentId;
    }
    return { category, path: "/" + path.join("/") };
  }).sort((a, b) => a.path.localeCompare(b.path, "en"));
}

export function readValidation(input: unknown) {
  const body = object(input, "body", ["categoryId", "revision", "itemKind", "values"]);
  if (body.itemKind !== "STOCK_TRACKED") return reject("itemKind", "Only stock-tracked items are supported.");
  if (typeof body.revision !== "number" || !Number.isSafeInteger(body.revision) || body.revision < 1) {
    return reject("revision", "Provide a valid taxonomy revision.");
  }
  const values = object(body.values, "values");
  if (Object.keys(values).length > 12) return reject("values", "Use up to twelve attribute values.");
  return { categoryId: match(body.categoryId, "categoryId", uuid, 36), revision: body.revision, values };
}

function accepts(attribute: Attribute, value: unknown) {
  switch (attribute.type) {
    case "BOOLEAN": return typeof value === "boolean";
    case "TEXT": return typeof value === "string" && value.length <= 500 && value.trim().length > 0 && !unsafe.test(value);
    case "DECIMAL": return typeof value === "string" && /^-?(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,6})?$/.test(value) && !unsafe.test(value);
    case "CHOICE": return typeof value === "string" && attribute.options.includes(value);
  }
}

export function validateValues(category: Category, values: Record<string, unknown>) {
  const issues: { key: string; code: "UNKNOWN_ATTRIBUTE" | "REQUIRED_ATTRIBUTE" | "INVALID_VALUE" }[] = [];
  const keys = new Set(category.attributes.map(item => item.key));
  for (const key of Object.keys(values)) {
    if (!keys.has(key)) issues.push({ key: /^[a-z0-9-]{1,40}$/.test(key) && !unsafe.test(key) ? key : "", code: "UNKNOWN_ATTRIBUTE" });
  }
  for (const attribute of category.attributes) {
    if (!Object.hasOwn(values, attribute.key)) {
      if (attribute.required) issues.push({ key: attribute.key, code: "REQUIRED_ATTRIBUTE" });
    } else if (!accepts(attribute, values[attribute.key])) {
      issues.push({ key: attribute.key, code: "INVALID_VALUE" });
    }
  }
  return issues;
}
