import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { caller, merchant, policies, product, variant } from "./fixture.mjs";

const origin = "https://catalog-products.example.test";

test("M03.02 native catalog lifecycle, SKU uniqueness and tenancy", { timeout: 180_000 }, t =>
  withWorkspaceFixture({ origin, ...policies }, async fixture => {
    const started = performance.now();
    const a = await merchant(fixture, origin, "Tenant A");
    const b = await merchant(fixture, origin, "Tenant B");
    const staff = await fixture.session();
    await seedBrowserMember(fixture, a.tenantId, staff, "MEMBER");
    const standard = await fixture.session(a.session.userId, false);
    await fixture.db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version) VALUES($1,$2,$3,$4,2)",
      [standard.sessionId, standard.userId, a.tenantId, a.membershipId]);
    const draft = product(a.category.id, [variant(" item-1 ", { onePiece: true }), variant("item-2")]);
    const key = randomUUID();

    await a.send("get", "products").expect(200).expect(({ body }) => assert.deepEqual(body.items, []));
    await caller(fixture.app, origin)("get", "products").expect(401);
    await caller(fixture.app, origin, staff)("get", "products").expect(403);
    await caller(fixture.app, origin, standard)("post", "products", { body: draft }).expect(403);
    await caller(fixture.app, origin, a.session, 1)("get", "products").expect(409);
    await a.send("post", "products", { body: { ...draft, kind: "SERVICE" } }).expect(422);
    await b.send("post", "products", { body: draft }).expect(422);

    const { body: created } = await a.send("post", "products", { body: draft, key }).expect(201).expect("ETag", '"1"');
    const item = "products/" + created.id;
    assert.equal(created.status, "DRAFT");
    await a.send("post", "products", { body: draft, key }).expect(201).expect(({ body }) => assert.deepEqual(body, created));
    await a.send("post", "products", { body: { ...draft, name: "Changed" }, key }).expect(409);
    await a.send("get", item).expect(200).expect(({ body }) => {
      assert.equal(body.variants[0].sku, "ITEM-1");
      assert.equal(body.variants[0].onePiece, true);
    });
    await b.send("get", item).expect(404);
    await b.send("put", item, { body: product(b.category.id, [variant("other")]), match: 1 }).expect(404);
    await a.send("post", "products", { body: product(a.category.id, [{ ...draft.variants[0], sku: "new-id-reuse" }]) }).expect(409);
    await a.send("put", item, { body: { ...draft, variants: draft.variants.slice(0, 1) }, match: 1 }).expect(422);
    await a.send("put", item, { body: { ...draft, variants: [{ ...draft.variants[0], sku: "changed" }, draft.variants[1]] }, match: 1 }).expect(409);

    const active = { ...draft, status: "ACTIVE", variants: draft.variants.map(row => ({ ...row, status: "ACTIVE" })) };
    await a.send("put", item, { body: active, match: 1 }).expect(422);
    for (const entry of active.variants) entry.attributes = { width: "2.50" };
    await a.send("put", item, { body: { ...active, taxonomyRevision: 1 }, match: 1 }).expect(409);
    await a.send("put", item, { body: active, match: 1, headers: { "X-CSRF-Token": "invalid" } }).expect(403);
    await a.send("put", item, { body: active, match: 1 }).expect(200).expect("ETag", '"2"');
    const { body: before } = await a.send("get", item).expect(200);
    await a.send("put", item, { body: active, match: 1 }).expect(409);
    await a.send("get", "products?q=item-2&tag=SAMPLE&status=ACTIVE&categoryId=" + a.category.id).expect(200)
      .expect(({ body }) => assert.deepEqual(body.items.map(row => row.id), [created.id]));
    const inactive = { ...active, variants: active.variants.map(row => ({ ...row, status: "ARCHIVED" })) };
    await a.send("put", item, { body: inactive, match: 2 }).expect(422);
    await a.send("put", item, { body: { ...active, status: "ARCHIVED", name: "Changed during archive" }, match: 2 }).expect(409);
    await a.send("put", item, { body: { ...active, status: "ARCHIVED" }, match: 2 }).expect(200).expect("ETag", '"3"');
    await a.send("get", item).expect(200).expect(({ body }) => assert.deepEqual(body, {
      ...before, status: "ARCHIVED", version: 3, variants: before.variants.map(row => ({ ...row, status: "ARCHIVED" })),
    }));
    await a.send("put", item, { body: active, match: 3 }).expect(409);
    await a.send("post", "products", { body: product(a.category.id, [variant("ITEM-1")]) }).expect(409);
    await b.send("post", "products", { body: product(b.category.id, [variant("item-1")]) }).expect(201);

    const parallel = await Promise.all(["race-sku", " RACE-SKU "].map(sku =>
      a.send("post", "products", { body: product(a.category.id, [variant(sku)]) })));
    assert.deepEqual(parallel.map(res => res.status).sort(), [201, 409]);
    assert.equal(parallel.find(res => res.status === 409).body.code, "SKU_CONFLICT");
    const { body: first } = await a.send("get", "products?limit=1").expect(200);
    const { body: second } = await a.send("get", "products?limit=1&cursor=" + first.nextCursor).expect(200);
    assert.notEqual(first.items[0].id, second.items[0].id);
    assert.equal(second.nextCursor, null);
    const { rows: [counts] } = await fixture.db.query("SELECT count(*)::int AS total FROM catalog_product_commands WHERE tenant_id=$1", [a.tenantId]);
    assert.equal(counts.total, 4);
    t.diagnostic(`PostgreSQL ${fixture.version}. Verified draft, activation, soft archive, two tenants and parallel SKU writes in ${Math.round(performance.now() - started)} ms.`);
  }));
