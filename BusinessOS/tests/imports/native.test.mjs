import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { authority, importFixture, supertest, until, withImportWorker, workbook } from "./fixtures.mjs";

const origin = "https://workspace.example.test";
const inspect = "/api/v1/imports/";

function client(app, actor) {
  const http = supertest(app.getHttpServer());
  function send(method, path, { body, match, key = randomUUID(), context = 2, csrf = actor.csrf, from = origin } = {}) {
    const request = http[method](inspect + path).set("Origin", from).set("X-Forwarded-Proto", "https")
      .set("Cookie", actor.cookie).set("X-Workspace-Context-Version", String(context));
    if (match !== undefined) request.set("If-Match", '"' + match + '"');
    if (body !== undefined) {
      request.set("X-CSRF-Token", csrf).set("Idempotency-Key", key);
      if (Buffer.isBuffer(body)) request.set("Content-Type", "application/octet-stream");
      request.send(body);
    }
    return request;
  }
  return send;
}

async function prepare(send, body, kind, filename, branchReference) {
  const format = filename.endsWith(".xlsx") ? "XLSX" : "CSV";
  const input = { kind, format, filename, sizeBytes: body.length, ...(branchReference ? { branchReference } : {}) };
  const key = randomUUID();
  const { body: intent } = await send("post", "uploads", { body: input, key }).expect(201);
  assert.equal((await send("post", "uploads", { body: input, key }).expect(201)).body.id, intent.id);
  await send("put", intent.id + "/content", { body, match: intent.version }).expect(202);
  return until(() => send("get", intent.id), ["MAPPING_READY", "FAILED", "REJECTED"]);
}

async function preview(send, job, fields) {
  const body = { importId: job.id, mapping: fields.map((field, columnIndex) => ({ field, columnIndex })) };
  const key = randomUUID(), match = job.version;
  await send("post", "preview", { body, key, match }).expect(202);
  await send("post", "preview", { body, key, match }).expect(202);
  await send("post", "preview", { body, match }).expect(409);
  return until(() => send("get", job.id), ["READY", "FAILED", "REJECTED"]);
}

test("M027-01 through M027-05: scoped dry runs, 10k rows, scan and worker replay", { timeout: 195_000 }, async t => {
  const fixture = importFixture();
  await withWorkspaceFixture({ origin, ...fixture.options }, async ({ app, db, session, version }) => {
    await withImportWorker(app, async service => {
      const a = randomUUID(), b = randomUUID();
      await db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A'),($2,'Tenant B')", [a, b]);
      const first = await session(), second = await session(), staff = await session();
      await seedBrowserMember({ db }, a, first, "OWNER");
      await seedBrowserMember({ db }, b, second, "OWNER");
      await seedBrowserMember({ db }, a, staff, "MEMBER");
      fixture.authorities.set(a, authority()); fixture.authorities.set(b, authority());
      const owner = client(app, first), other = client(app, second), nonOwner = client(app, staff);
      t.diagnostic("Checking admission, role, and branch guards.");
      const intent = { kind: "PRODUCTS", format: "CSV", filename: "sample.csv", sizeBytes: 24 };
      await nonOwner("post", "uploads", { body: intent }).expect(403);
      await owner("post", "uploads", { body: intent, from: "https://untrusted.example.test" }).expect(403);
      await owner("post", "uploads", { body: intent, csrf: "invalid" }).expect(403);
      await owner("post", "uploads", { body: intent, context: 1 }).expect(409);
      await owner("post", "uploads", { body: { ...intent, sizeBytes: 4194305 } }).expect(413);
      const template = await owner("get", "templates/PRODUCTS").expect(200);
      assert.match(template.headers["content-type"], /text\/csv/);
      assert.match(template.text, /"sku","name","unit"/);
      const branchClient = actor => supertest(app.getHttpServer()).post("/api/v1/settings/branches")
        .set("Origin", origin).set("X-Forwarded-Proto", "https").set("Cookie", actor.cookie)
        .set("X-Workspace-Context-Version", "2").set("X-CSRF-Token", actor.csrf).set("Idempotency-Key", randomUUID());
      const local = (await branchClient(first).send({ code: "A", name: "Tenant A Branch",
        initialLocation: { code: "A1", name: "Stock A", kind: "IN_STORE" } }).expect(201)).body;
      const foreign = (await branchClient(second).send({ code: "B", name: "Tenant B Branch",
        initialLocation: { code: "B1", name: "Stock B", kind: "IN_STORE" } }).expect(201)).body;
      fixture.authorities.get(a).branchLocations.set(local.id, new Set([local.primaryLocationId]));
      await owner("post", "uploads", { body: { ...intent, kind: "OPENING_STOCK", branchReference: foreign.id } }).expect(404);

      const main = Buffer.from("Item code,Display name,Unit\r\n" + Array.from({ length: 10_000 }, (_, i) => {
        if (i < 2) return "DUP,Duplicate,EA";
        if (i === 2) return "EXISTING,Already there,EA";
        if (i === 3) return "A3,=1+1,EA";
        if (i === 4) return "A4,Missing unit";
        if (i === 5) return "A5,Wrong unit,UNKNOWN";
        return "A" + i + ",Synthetic item,EA";
      }).join("\r\n"));
      const start = performance.now(), rss = process.memoryUsage().rss;
      const mapped = await prepare(owner, main, "PRODUCTS", "catalog.csv");
      t.diagnostic("10k source inspected. Checking isolation and mapping.");
      assert.deepEqual(mapped.columns.map(column => column.label), ["Item code", "Display name", "Unit"]);
      await other("get", mapped.id).expect(404);
      await other("put", mapped.id + "/content", { body: Buffer.from("synthetic"), match: 1 }).expect(404);
      await owner("post", "preview", { body: { importId: mapped.id, mapping: [{ field: "name", columnIndex: 0 }] },
        match: mapped.version }).expect(422);
      const ready = await preview(owner, mapped, ["sku", "name", "unit"]);
      assert.equal(ready.status, "READY");
      assert.deepEqual(ready.counts, { accepted: 9994, warnings: 0, rejected: 6 });
      const page = await owner("get", ready.id + "/rows?limit=2&status=REJECTED").expect(200);
      assert.equal(page.body.items.length, 2); assert.ok(page.body.nextCursor);
      assert.equal(page.body.items[0].issues[0].code, "DUPLICATE_SKU");
      await owner("get", ready.id + "/rows?limit=2&status=ACCEPTED&cursor=" + encodeURIComponent(page.body.nextCursor)).expect(400);
      const exported = await owner("get", ready.id + "/errors").expect(200);
      assert.match(exported.text, /FORMULA_NOT_ALLOWED/);
      assert.ok(!exported.text.includes("=1+1"));
      await other("get", ready.id + "/rows").expect(404);
      await other("get", ready.id + "/errors").expect(404);
      const plan = (await db.query("EXPLAIN (ANALYZE, FORMAT JSON) SELECT row_number FROM import_rows"
        + " WHERE tenant_id=$1 AND job_id=$2 AND mapping_version=$3 AND status='REJECTED' ORDER BY row_number LIMIT 25",
      [a, ready.id, ready.mappingVersion])).rows[0]["QUERY PLAN"][0];
      t.diagnostic("PostgreSQL " + version + ", 10,000 rows end to end " + (performance.now() - start).toFixed(1)
        + " ms; process RSS delta " + ((process.memoryUsage().rss - rss) / 1048576).toFixed(1)
        + " MiB; reject lookup " + plan["Execution Time"] + " ms.");
      await service.process({ tenant: a, job: ready.id, generation: 2 });
      assert.equal((await db.query("SELECT count(*)::int AS count FROM import_rows WHERE job_id=$1", [ready.id])).rows[0].count, 10_000);
      const stock = await prepare(owner, Buffer.from("sku,locationRef,quantity,effectiveAt\nEXISTING," + foreign.primaryLocationId
        + ",1.00,2026-12-08T00:00:00Z\nEXISTING," + local.primaryLocationId + ",1.25,2026-12-08T00:00:00Z"),
      "OPENING_STOCK", "stock.csv", local.id);
      assert.deepEqual((await preview(owner, stock, ["sku", "locationRef", "quantity", "effectiveAt"])).counts,
        { accepted: 1, warnings: 0, rejected: 1 });
      const variants = await prepare(owner, workbook([["parentSku", "name", "sku"], ["EXISTING", "Variant A", "VAR-1"],
        ["EXISTING", "Variant B", "VAR-2"]], true), "VARIANTS", "variants.xlsx");
      assert.deepEqual((await preview(owner, variants, ["parentSku", "name", "sku"])).counts, { accepted: 1, warnings: 0, rejected: 1 });
      for (const kind of ["CUSTOMERS", "SUPPLIERS"]) {
        const contact = await prepare(owner, Buffer.from("name,reference,email\nTest Contact,CONTACT,fixture@example.test"), kind, "contact.csv");
        const result = await preview(owner, contact, ["name", "reference", "email"]);
        assert.deepEqual(result.counts, { accepted: 0, warnings: 1, rejected: 0 });
        const { body } = await owner("get", result.id + "/rows").expect(200);
        assert.deepEqual(body.items[0].values, {});
      }
      const invalid = await prepare(owner, Buffer.from([0xff, 0xfe, 0x00, 0x01]), "PRODUCTS", "invalid.csv");
      assert.equal(invalid.errorCode, "INVALID_FILE");
      fixture.settings.scanner = "rejected";
      const quarantined = await prepare(owner, Buffer.from("sku,name,unit\nAA,Fixture,EA"), "PRODUCTS", "blocked.csv");
      assert.equal(quarantined.errorCode, "SCAN_REJECTED"); assert.deepEqual(quarantined.columns, []);
      fixture.settings.scanner = "unavailable";
      const failed = await prepare(owner, Buffer.from("sku,name,unit\nAA,Fixture,EA"), "PRODUCTS", "retry.csv");
      assert.equal(failed.errorCode, "PROCESSING_UNAVAILABLE");
      const cancel = (await owner("post", "uploads", { body: intent }).expect(201)).body;
      await owner("post", cancel.id + "/cancel", { body: {}, match: cancel.version }).expect(200);
      await owner("post", cancel.id + "/cancel", { body: {}, match: cancel.version }).expect(200);
      await owner("put", cancel.id + "/content", { body: Buffer.alloc(24), match: cancel.version }).expect(409);
      assert.deepEqual((await db.query("SELECT status FROM tenants ORDER BY display_name")).rows, [{ status: "DRAFT" }, { status: "DRAFT" }]);
      await db.query("UPDATE sessions SET idle_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [first.sessionId]);
      await owner("get", ready.id).expect(401);
    });
  });
});
