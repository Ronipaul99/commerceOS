import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { caller, merchant, product, variant } from "../catalog-products/fixture.mjs";
import { configuration, intent, photo, sharp } from "./fixture.mjs";

const origin = "https://catalog-media.example.test";
const binary = { "Content-Type": "application/octet-stream" };

test("M03.03 private media, fail-closed scan, replay and indexed catalog search", { timeout: 200_000 }, async t => {
  const config = configuration();
  await withWorkspaceFixture({ origin, ...config }, async fixture => {
    const a = await merchant(fixture, origin, "Tenant A");
    const b = await merchant(fixture, origin, "Tenant B");
    const staff = await fixture.session();
    await seedBrowserMember(fixture, a.tenantId, staff, "MEMBER");
    const draft = product(a.category.id, [variant("teapot-10")]);
    const { body: created } = await a.send("post", "products", { body: draft }).expect(201);
    const path = "products/" + created.id;
    const gallery = path + "/media";
    const start = gallery + "/intents";
    const content = id => gallery + "/" + id + "/content";
    const upload = (id, body) => a.send("put", content(id), { body, headers: binary });
    const bytes = await photo();
    const body = intent(bytes, "Side view");
    const key = randomUUID();
    await a.send("get", gallery).expect(200, { version: 1, items: [] });
    await caller(fixture.app, origin, staff)("get", gallery).expect(403);
    await b.send("get", gallery).expect(404);
    await caller(fixture.app, origin, a.session, 1)("get", gallery).expect(409);
    await a.send("post", start, { body, headers: { "X-CSRF-Token": "wrong" } }).expect(403);
    for (const invalid of [{ url: "https://example.test/a.png" }, { alt: " " }, { mediaType: "image/svg+xml" }, { sizeBytes: 2097153 }]) {
      await a.send("post", start, { body: { ...body, ...invalid } }).expect(422);
    }
    const { body: first } = await a.send("post", start, { body, key }).expect(201);
    await a.send("post", start, { body, key }).expect(201, first);
    await a.send("post", start, { body: { ...body, alt: "Other" }, key }).expect(409);
    await b.send("put", content(first.id), { body: bytes, headers: binary }).expect(404);
    await upload(first.id, Buffer.alloc(bytes.length)).expect(422);
    const fake = Buffer.from("<svg></svg>");
    const { body: spoof } = await a.send("post", start, { body: intent(fake, "Spoof") }).expect(201);
    await upload(spoof.id, fake).expect(422);
    const expired = (await a.send("post", start, { body }).expect(201)).body;
    await fixture.db.query("UPDATE catalog_product_media SET created_at=now()-interval '11 minutes' WHERE tenant_id=$1 AND id=$2",
      [a.tenantId, expired.id]);
    await upload(expired.id, bytes).expect(422);
    await a.send("put", content(first.id), { body: bytes, headers: { ...binary, "X-CSRF-Token": "wrong" } }).expect(403);
    config.mediaPolicy.scan = async () => "rejected";
    await upload(first.id, bytes).expect(422);
    config.mediaPolicy.scan = async () => "unavailable";
    await upload(first.id, bytes).expect(503);
    assert.equal(config.objects.size, 0);
    await a.send("get", gallery).expect(200, { version: 1, items: [] });
    config.mediaPolicy.scan = async () => "clean";
    const read = config.mediaPolicy.storage.read;
    config.mediaPolicy.storage.read = async () => undefined;
    await upload(first.id, bytes).expect(503);
    await a.send("get", gallery).expect(200, { version: 1, items: [] });
    config.mediaPolicy.storage.read = read;
    await Promise.all([upload(first.id, bytes).expect(200, first), upload(first.id, bytes).expect(200, first)]);
    const { body: second } = await a.send("post", start, { body: { ...body, alt: "Top view" } }).expect(201);
    await upload(second.id, bytes).expect(200);
    const { body: page } = await a.send("get", gallery).expect(200).expect("ETag", '"3"');
    assert.deepEqual(page.items.map(i => i.id), [first.id, second.id]);
    const signed = content(first.id) + "?grant=" + page.items[0].grant;
    await b.send("get", signed).expect(404);
    await a.send("get", signed + "x").expect(404);
    await a.send("get", content(second.id) + "?grant=" + page.items[0].grant).expect(404);
    config.mediaPolicy.storage.read = async () => Buffer.from("changed");
    await a.send("get", signed).expect(503);
    config.mediaPolicy.storage.read = read;
    const file = await a.send("get", signed).expect(200).expect("Cache-Control", "private, no-store");
    const metadata = await sharp(file.body).metadata();
    assert.deepEqual([metadata.format, metadata.width, metadata.height, metadata.exif, metadata.icc], ["webp", 1280, 640, undefined, undefined]);
    assert.ok((await sharp(bytes).metadata()).exif);
    const ordered = { items: [{ ...second, alt: "Top" }, { ...first, alt: "Side" }] };
    await a.send("put", gallery, { body: { items: [ordered.items[0]] }, match: 3 }).expect(422);
    const reorder = { body: ordered, match: 3, key: randomUUID() };
    await a.send("put", gallery, reorder).expect(200, { version: 4 });
    await a.send("put", gallery, reorder).expect(200, { version: 4 });
    await a.send("put", gallery, { body: ordered, match: 3 }).expect(409);
    assert.deepEqual((await a.send("get", gallery)).body.items.map(({ id, alt }) => ({ id, alt })), ordered.items);

    const active = { ...draft, name: "Blue kettle", status: "ACTIVE",
      variants: draft.variants.map(row => ({ ...row, label: "Indigo", status: "ACTIVE", attributes: { width: "20" } })) };
    await a.send("put", path, { body: active, match: 1 }).expect(200);
    await a.send("get", "products?q=First").expect(200).expect(r => assert.equal(r.body.items.length, 0));
    await a.send("get", "products?q=INDIGO&status=ACTIVE").expect(200).expect(r => assert.equal(r.body.items.length, 1));
    await a.send("put", path, { body: { ...active, status: "ARCHIVED" }, match: 2 }).expect(200);
    await a.send("get", "products?q=INDIGO&status=ACTIVE").expect(200).expect(r => assert.equal(r.body.items.length, 0));
    await a.send("get", gallery).expect(200).expect(r => assert.equal(r.body.items.length, 2));
    await a.send("post", start, { body }).expect(409);
    await a.send("put", gallery, { body: ordered, match: 4 }).expect(409);

    const db = fixture.db;
    await db.query("WITH seeded AS (INSERT INTO catalog_products (tenant_id,id,category_id,name,tags,status,version)"
      + " SELECT $1,gen_random_uuid(),$2,'Vessel '||n,'{}','DRAFT',1 FROM generate_series(1,10000) n RETURNING id,name)"
      + " INSERT INTO catalog_variants (tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes)"
      + " SELECT $1,gen_random_uuid(),id,'BATCH-'||split_part(name,' ',2),name,'DRAFT',false,'{}' FROM seeded", [a.tenantId,a.category.id]);
    await db.query("ANALYZE catalog_products; ANALYZE catalog_variants; ANALYZE catalog_variant_codes");
    await checkBarcodeLookup(t, fixture, a, b, staff);
    const started = performance.now();
    for (let i = 0; i < 15; i++) {
      await a.send("get", "products?q=batch-" + (9700 + i)).expect(200).expect(r => assert.equal(r.body.items.length, 1));
    }
    t.diagnostic("PostgreSQL " + fixture.version + " 10,000 products, 15 distinct selective API requests in "
      + Math.round(performance.now() - started) + " ms");
    const one = (await a.send("get", "products?q=vessel&limit=50").expect(200)).body;
    const two = (await a.send("get", "products?q=vessel&limit=50&cursor=" + one.nextCursor).expect(200)).body;
    assert.equal(new Set([...one.items, ...two.items].map(row => row.id)).size, 100);
    await b.send("get", "products?q=vessel").expect(200).expect(r => assert.equal(r.body.items.length, 0));
    for (const [table, column, value, index] of [
      ["catalog_products", "name", "vessel 9123", "catalog_products_name_terms"],
      ["catalog_variants", "normalized_sku || ' ' || label", "batch-9123", "catalog_variants_terms"],
    ]) {
      const plan = await db.query("EXPLAIN (ANALYZE,BUFFERS) SELECT id FROM " + table + " WHERE tenant_id=$1 AND catalog_terms(lower("
        + column + ")) @> catalog_terms($2)", [a.tenantId, value]);
      const explain = plan.rows.map(row => row["QUERY PLAN"]).join("\n");
      t.diagnostic(explain);
      assert.ok(explain.includes(index));
    }
  });
});

async function checkBarcodeLookup(t, fixture, a, b, staff) {
  const url = "products/lookup/barcode?code=";
  const lookup = (value, actor = a) => actor.send("get", url + encodeURIComponent(value));
  const first = variant("LABEL-A", { barcode: "00017", attributes: { width: "14" } });
  const second = variant("LABEL-B", { barcode: "AMV-0123456789ABCDEF0123", attributes: { width: "20" } });
  const draft = product(a.category.id, [first,second], { name: "Two sizes" });
  const { body: created } = await a.send("post", "products", { body: draft }).expect(201);
  const path = "products/" + created.id;
  await lookup(first.barcode).expect(404);
  const active = { ...draft, status: "ACTIVE", variants: draft.variants.map(row => ({...row, status: "ACTIVE"})) };
  await a.send("put",path,{body:active,match:1}).expect(200);
  const alias = "Alt+7/Blue";
  const body = {variantId:second.id, aliases:[alias]};
  await a.send("put",path + "/barcodes",{body,match:2}).expect(200);
  const commands = async () => (await fixture.db.query(
    "SELECT count(*) FROM catalog_product_commands WHERE tenant_id=$1 AND product_id=$2", [a.tenantId, created.id])).rows[0].count;
  const before = await commands();

  for (const [code,id,kind,source] of [[first.barcode,first.id,"PRIMARY","MANUFACTURER"],
    [second.barcode,second.id,"PRIMARY","INTERNAL"],[alias.toLowerCase(),second.id,"ALIAS","MANUFACTURER"]]) {
    const result = await lookup(code).expect(200).expect("Cache-Control","private, no-store");
    assert.deepEqual([result.body.product.id,result.body.variantId,result.body.kind,result.body.source],[created.id,id,kind,source]);
    assert.equal(result.body.product.version,3);
  }
  await caller(fixture.app,origin)("get",url + first.barcode).expect(401);
  await caller(fixture.app,origin,staff)("get",url + first.barcode).expect(403);
  await caller(fixture.app,origin,a.session,1)("get",url + first.barcode).expect(409);
  await lookup(first.barcode,b).expect(404);
  for (const bad of ["", "A".repeat(49), "bad code", "A\nB"]) await lookup(bad).expect(400);
  await a.send("get",url + "00017&code=00018").expect(400);
  await a.send("get",url + "00017&tenantId=" + b.tenantId).expect(400);

  // BC-01 leaves ambiguous legacy values reserved without assigning a variant.
  await fixture.db.query(`INSERT INTO catalog_variant_codes
    (tenant_id,normalized_value,value,kind,source,assigned_version) VALUES ($1,'AMBIG','AMBIG','BLOCKED','LEGACY',0)`,[a.tenantId]);
  for (const bad of ["AMBIG", "17", "0001", "LABEL-A", "NO-MATCH"]) {
    const miss = await lookup(bad).expect(404);
    assert.equal(JSON.stringify(miss.body).includes(created.id),false);
  }
  const plan = await fixture.db.query("EXPLAIN (ANALYZE,BUFFERS) SELECT variant_id FROM catalog_variant_codes"
    + " WHERE tenant_id=$1 AND normalized_value=$2 AND kind IN ('PRIMARY','ALIAS') AND retired_at IS NULL",
  [a.tenantId,first.barcode]);
  assert.match(plan.rows.map(row => row["QUERY PLAN"]).join("\n"),/catalog_variant_codes_pkey/);
  const started = performance.now();
  for (let n=0; n<15; n++) await lookup(n%2 ? first.barcode : alias).expect(200);
  t.diagnostic("BC-02 tenant/code index used. 15 repeated barcode API reads in " + Math.round(performance.now()-started) + " ms.");
  assert.equal(await commands(),before);
  await a.send("put",path + "/barcodes",{body:{...body,aliases:[]},match:3}).expect(200);
  await lookup(alias).expect(404);
  const partial = {...active,variants:[active.variants[0],{...active.variants[1],status:"ARCHIVED"}]};
  await a.send("put",path,{body:partial,match:4}).expect(200);
  await lookup(second.barcode).expect(404);
  await lookup(first.barcode).expect(200);
  await a.send("put",path,{body:{...partial,status:"ARCHIVED"},match:5}).expect(200);
  await lookup(first.barcode).expect(404);
}
