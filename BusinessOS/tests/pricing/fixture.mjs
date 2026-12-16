import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { URL } from "node:url";
import { merchant, policies, product, variant } from "../catalog-products/fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
export const origin = "https://pricing.example.test";
export function setup() {
  const grants = new Map();
  const pricing = {
    key: randomBytes(32),
    authorize: (tenant, member, policy) => policy === "test-v1" ? grants.get(tenant + member) : undefined,
    quantityScale: () => 3,
    // Fixed synthetic response for exercising both display modes. No statutory formula.
    tax: (_tenant, treatment) => treatment === "sample" ? 2n : undefined,
  };
  return { ...policies, pricing, grants,
    branchPolicy: async () => ({ canManage: true, branchIds: [] }),
    auditPolicy: { capture: () => true, read: () => true, export: () => false } };
}

export function api(app, url, session) {
  return (method, path, body, match, key = randomUUID()) => {
    const op = request(app.getHttpServer())[method]("/api/v1/" + path).set("Origin", url)
      .set("X-Forwarded-Proto", "https").set("X-Workspace-Context-Version", "2")
      .set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf);
    if (match) op.set("If-Match", '"' + match + '"');
    if (body) op.set("Idempotency-Key", key).send(body);
    return op;
  };
}

export async function seed(fixture, config, name, url = origin) {
  const owner = await merchant(fixture, url, name);
  const send = api(fixture.app, url, owner.session);
  const branches = [];
  for (const code of ["MAIN", "ANNEX"]) {
    const { body } = await send("post", "settings/branches", { code, name: name + " " + code,
      initialLocation: { code: "PRIMARY", name: "Primary", kind: "IN_STORE" } }).expect(201);
    branches.push(body.id);
  }
  const rights = { branches, channels: ["DIRECT", "SOCIAL"], edit: true, writeCost: true, readCost: true,
    discountBps: 1000, overrideBps: 2000 };
  config.grants.set(owner.tenantId + owner.membershipId, rights);
  await fixture.db.query("INSERT INTO pricing_policies(tenant_id,version,currency,exponent,rounding,treatment,authority,effective_from)"
    + " VALUES($1,1,'USD',2,'HALF_EVEN','sample','test-v1',now())", [owner.tenantId]);
  const draft = product(owner.category.id, [variant("BOWL"), variant("BOWL-L")], { name: "Clay bowl" });
  const { body: created } = await owner.send("post", "products", { body: draft }).expect(201);
  const active = { ...draft, status: "ACTIVE", variants: draft.variants.map((v, index) => ({
    ...v, status: "ACTIVE", label: index ? "Large" : "Small", attributes: { width: "10" },
  })) };
  await owner.send("put", "products/" + created.id, { body: active, match: 1 }).expect(200);
  const id = active.variants[0].id;
  const root = "pricing/variants/" + id;
  return { ...owner, send, rights, id, second: active.variants[1].id, root, path: root + "/schedule", branches,
    input: { branchId: branches[0], channelCode: "DIRECT", lines: [{ variantId: id, quantity: "2" }] } };
}

export const price = { validFrom: "NOW", validUntil: null, saleMinor: "501", taxDisplay: "EXCLUSIVE",
  comparisonMinor: "700", reason: "Initial schedule" };
