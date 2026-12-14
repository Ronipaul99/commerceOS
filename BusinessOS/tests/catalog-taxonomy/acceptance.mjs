import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
export const origin = "https://catalog.example.test";
export const catalogPolicy = { entitled: () => true };

export async function catalogTenant(fixture, name, { elevated = true, kind = "OWNER" } = {}) {
  const tenantId = randomUUID();
  const session = await fixture.session(undefined, elevated);
  await fixture.db.query("INSERT INTO tenants(id,display_name,status) VALUES ($1,$2,'ACTIVE')", [tenantId, name]);
  const membershipId = await seedBrowserMember(fixture, tenantId, session, kind);
  return { tenantId, membershipId, session };
}

function caller(app, session, contextVersion = 2) {
  const http = request(app.getHttpServer());
  const route = "/api/v1/catalog/taxonomy";
  return (method, path = "", { body, key, revision, headers = {} } = {}) => {
    const operation = http[method](route + path).set("Origin", origin).set("X-Forwarded-Proto", "https")
      .set("X-Workspace-Context-Version", String(contextVersion));
    if (session) operation.set("Cookie", session.cookie).set("X-CSRF-Token", session.csrf);
    if (body) operation.send(body);
    if (key) operation.set("Idempotency-Key", key);
    if (revision) operation.set("If-Match", '"' + revision + '"');
    return operation.set(headers);
  };
}

const attr = (key, type, options = {}) => ({
  key, label: key, type, unit: null, required: false, options: [], translations: [], ...options,
});
const category = (label, slug, options = {}) => ({
  id: randomUUID(), label, slug, parentId: null, translations: [], attributes: [], ...options,
});

export async function exerciseCatalog(t, fixture) {
  const { app, db } = fixture;
  const start = performance.now();
  const a = await catalogTenant(fixture, "Ceramics fixture");
  const b = await catalogTenant(fixture, "Stationery fixture");
  const staff = await fixture.session();
  await seedBrowserMember(fixture, a.tenantId, staff, "MEMBER");
  const plainOwner = await fixture.session(a.session.userId, false);
  await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version) VALUES($1,$2,$3,$4,2)",
    [plainOwner.sessionId, plainOwner.userId, a.tenantId, a.membershipId]);
  const A = caller(app, a.session), B = caller(app, b.session);
  async function put(actor, body, revision, key = randomUUID(), headers) {
    return actor("put", "", { body, revision, key, headers });
  }
  const validate = (actor, row, values, { revision = 2, itemKind = "STOCK_TRACKED" } = {}) =>
    actor("post", "/validate", { body: { categoryId: row.id, revision, values, itemKind } });

  await t.test("CAT01 blank merchant-defined hierarchy, typed values and optional presets", async cases => {
    assert.deepEqual((await A("get").expect(200)).body, { revision: 1, presets: [], categories: [], canEdit: true });
    const parent = category("Ceramics", "goods");
    const attributes = [
      attr("length", "DECIMAL", { unit: "cm", required: true, translations: [{ locale: "fr", label: "Longueur" }] }),
      attr("glazed", "BOOLEAN", { required: true }),
      attr("shape", "CHOICE", { options: ["Round", "Square"] }),
      attr("finish", "TEXT"),
    ];
    const child = category("Bowls", "bowls", { parentId: parent.id, attributes, translations: [{ locale: "fr", label: "Bols" }] });
    const independent = category("Vases", "vases", { parentId: parent.id });
    const preset = { id: randomUUID(), label: "Dimensions", attributes: attributes.slice(0, 1) };
    const definition = { categories: [child, independent, parent], presets: [preset] };
    const key = randomUUID();
    assert.deepEqual((await put(A, definition, 1, key)).body, { revision: 2 });
    const published = (await A("get").expect(200).expect("ETag", '"2"')).body;
    assert.deepEqual(published.presets, [preset]);
    assert.ok(published.categories.findIndex(row => row.id === parent.id) < published.categories.findIndex(row => row.id === child.id));
    assert.deepEqual(published.categories.find(row => row.id === child.id), child);
    const values = { length: "12.50", glazed: false, shape: "Round", finish: "Matte" };
    assert.deepEqual((await validate(A, child, values).expect(200)).body, { revision: 2, valid: true, issues: [] });
    assert.equal((await validate(A, independent, {}).expect(200)).body.valid, true);
    const invalid = (await validate(A, child, { length: 12.5, shape: "round", size: "XL" }).expect(200)).body;
    assert.deepEqual(invalid.issues, [
      { key: "size", code: "UNKNOWN_ATTRIBUTE" }, { key: "length", code: "INVALID_VALUE" },
      { key: "glazed", code: "REQUIRED_ATTRIBUTE" }, { key: "shape", code: "INVALID_VALUE" },
    ]);

    await cases.test("CAT02 unsupported scope, malformed fields, duplicates and cycles", async () => {
      await validate(A, child, {}, { itemKind: "SERVICE" }).expect(422);
      await validate(A, child, {}, { itemKind: "NON_STOCK" }).expect(422);
      await validate(A, child, {}, { revision: 1 }).expect(409);
      const withChange = change => ({ ...definition, categories: [child, independent, { ...parent, ...change }] });
      for (const invalid of [
        withChange({ slug: child.slug }), withChange({ parentId: child.id }), withChange({ parentId: randomUUID() }),
        withChange({ label: "<b>Ceramics</b>" }), withChange({ attributes: [attr("cost", "CURRENCY")] }),
        withChange({ attributes: [attr("branch-id", "TEXT")] }), withChange({ translations: [{ locale: "en_uk", label: "Invalid" }] }),
        { ...definition, categories: [parent] },
      ]) assert.equal((await put(A, invalid, 2)).status, 422);
    });

    await cases.test("CAT03 tenant and role authorization, independent exports, request protection", async () => {
      assert.deepEqual((await B("get").expect(200)).body.categories, []);
      const other = category("Paper", parent.slug);
      assert.equal((await put(B, { categories: [other], presets: [] }, 1, key)).status, 200);
      await validate(B, child, {}).expect(404);
      const download = await A("get", "/export").expect(200).expect("Cache-Control", "private, no-store");
      assert.match(download.headers["content-disposition"], /catalog-taxonomy\.json/);
      assert.ok(download.body.categories.some(row => row.id === child.id));
      assert.ok(!Object.hasOwn(download.body, "canEdit"));
      assert.deepEqual((await B("get", "/export").expect(200)).body.categories, [other]);
      assert.equal((await caller(app, plainOwner)("get").expect(200)).body.canEdit, false);
      assert.equal((await put(caller(app, plainOwner), definition, 2)).status, 403);
      await caller(app, staff)("get", "/export").expect(403);
      await caller(app)("get").expect(401);
      await caller(app, a.session, 1)("get").expect(409);
      await A("get", "/export?tenantId=" + b.tenantId).expect(400);
      assert.equal((await put(A, definition, 2, randomUUID(), { "X-CSRF-Token": "invalid" })).status, 403);
      await assert.rejects(db.query("UPDATE catalog_taxonomy_categories SET parent_id=$1 WHERE tenant_id=$2 AND id=$3",
        [parent.id, b.tenantId, other.id]), { code: "23503" });
      await assert.rejects(db.query("UPDATE catalog_taxonomy_categories SET slug=$1 WHERE tenant_id=$2 AND id=$3",
        [parent.slug, a.tenantId, child.id]), { code: "23505" });
    });

    await cases.test("CAT04 atomic publish, durable retry, concurrency and stable category IDs", async () => {
      assert.deepEqual((await put(A, definition, 1, key)).body, { revision: 2 });
      const changed = { ...definition, categories: [child, independent, { ...parent, label: "Handmade" }] };
      assert.equal((await put(A, changed, 1, key)).body.code, "IDEMPOTENCY_KEY_REUSE");
      assert.equal((await put(A, changed, 1)).body.code, "VERSION_CONFLICT");
      const results = await Promise.all([put(A, changed, 2), put(A, changed, 2)]);
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      assert.deepEqual((await put(A, definition, 1, key)).body, { revision: 2 });
      const latest = (await A("get").expect(200)).body;
      assert.equal(latest.revision, 3);
      assert.equal(latest.categories.find(row => row.id === parent.id).label, "Handmade");
      const count = (await db.query("SELECT count(*)::int AS total FROM catalog_taxonomy_commands WHERE tenant_id=$1", [a.tenantId])).rows[0];
      assert.equal(count.total, 2);
      if (fixture.failReceipt) {
        const next = randomUUID();
        fixture.failReceipt(true);
        try { assert.equal((await put(A, definition, 3, next)).status, 503); }
        finally { fixture.failReceipt(false); }
        assert.equal((await A("get").expect(200)).body.revision, 3);
        assert.deepEqual((await put(A, definition, 3, next)).body, { revision: 4 });
      }
    });
  });
  t.diagnostic(`Fixture server ${fixture.version}. Acceptance sequence took ${Math.round(performance.now() - start)} ms.`);
}
