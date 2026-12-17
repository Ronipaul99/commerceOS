import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { catalogPolicy, catalogTenant } from "../catalog-taxonomy/acceptance.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
export const policies = { catalogPolicy, productPolicy: catalogPolicy };

export function caller(app, origin, session, version = 2) {
  return (method, path, { body, key = randomUUID(), match, headers = {} } = {}) => {
    const operation = request(app.getHttpServer())[method]("/api/v1/catalog/" + path)
      .set("Origin", origin).set("X-Forwarded-Proto", "https").set("X-Workspace-Context-Version", String(version));
    if (session) operation.set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf);
    if (method !== "get") operation.set("Idempotency-Key", key);
    if (match !== undefined) operation.set("If-Match", '"' + match + '"');
    if (body !== undefined) operation.send(body);
    return operation.set(headers);
  };
}

export async function merchant(fixture, origin, name, options) {
  const account = await catalogTenant(fixture, name, options);
  const send = caller(fixture.app, origin, account.session);
  const category = {
    id: randomUUID(), parentId: null, slug: "sample", label: name + " category", translations: [],
    attributes: [{ key: "width", label: "Width", type: "DECIMAL", required: true, unit: "cm", translations: [], options: [] }],
  };
  await send("put", "taxonomy", { body: { categories: [category], presets: [] }, match: 1 }).expect(200);
  return { ...account, send, category };
}

export const variant = (sku, changes = {}) => ({
  id: randomUUID(), sku, label: "First variant", barcode: null, status: "DRAFT", onePiece: false, attributes: {}, ...changes,
});

export const product = (categoryId, variants, changes = {}) => ({
  categoryId, variants, name: "Sample product", brand: null, description: null, tags: ["sample"],
  taxonomyRevision: 2, status: "DRAFT", ...changes,
});
