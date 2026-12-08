import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import { ImportCommitService } from "../../apps/api/dist/import-commit/service.js";
import { startImportWorker } from "../../apps/api/dist/imports/worker.js";
import { seal } from "../../apps/api/dist/owner-auth/crypto.js";
import { authority, importFixture, supertest, until, withImportWorker } from "../imports/fixtures.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";

export function commitFixture() {
  const fixture = importFixture();
  fixture.options.importPolicy.commitEnabled = tenant => fixture.authorities.has(tenant);
  return fixture;
}

export async function setup(context, fixture, label) {
  const { db, session, identity } = context;
  const tenant = randomUUID(), actor = await session();
  await db.query("INSERT INTO tenants(id,display_name) VALUES($1,$2)", [tenant, label]);
  await db.query("INSERT INTO fixture_tenant(id,label) VALUES($1,$2)", [tenant, label]);
  const membership = await seedBrowserMember(context, tenant, actor, "OWNER");
  fixture.authorities.set(tenant, authority({ skus: new Set(), skuQuantityScales: new Map(), contactReferences: new Set() }));
  async function sku(code, scale) {
    const id = randomUUID();
    await db.query("INSERT INTO fixture_import_entities(tenant_id,id,namespace,normal_key,kind,unit,quantity_scale,details)"
      + " VALUES($1,$2,'CATALOG',$3,'PRODUCTS','EA',$4,$5)", [tenant, id, code, scale,
      seal(identity.keys.sealing, "fixture-import-entity:" + tenant + ":" + id, { name: "Synthetic stock" })]);
    fixture.authorities.get(tenant).skus.add(code);
    fixture.authorities.get(tenant).skuQuantityScales.set(code, scale);
    return id;
  }
  return { tenant, actor, membership, sku };
}

export async function withCommitWorker(app, run) {
  return withImportWorker(app, async (_preview, connection) => {
    const service = app.get(ImportCommitService);
    async function worker() {
      const stop = await startImportWorker(service, connection, "m0208-" + randomUUID(), randomBytes(32), "commit");
      let stopped = false;
      return async () => { if (!stopped) { stopped = true; await stop(); } };
    }
    return run(service, worker);
  });
}

export function client(app, actor, origin) {
  const http = supertest(app.getHttpServer());
  return (method, path, { body, match, key = randomUUID(), version = 2, csrf = actor.csrf } = {}) => {
    const request = http[method]("/api/v1/" + path).set("Origin", origin).set("X-Forwarded-Proto", "https")
      .set("Cookie", actor.cookie).set("X-Workspace-Context-Version", String(version));
    if (match !== undefined) request.set("If-Match", '"' + match + '"');
    if (body !== undefined) {
      request.set("X-CSRF-Token", csrf).set("Idempotency-Key", key);
      if (Buffer.isBuffer(body)) request.set("Content-Type", "application/octet-stream");
      request.send(body);
    }
    return request;
  };
}

export async function createPreview(send, rows, mapping, kind = "PRODUCTS", branchReference) {
  const body = Buffer.from([mapping.join(","), ...rows].join("\n"));
  const created = await send("post", "imports/uploads", { body: { kind, format: "CSV", filename: "fixture.csv",
    sizeBytes: body.length, ...(branchReference ? { branchReference } : {}) } }).expect(201);
  const path = "imports/" + created.body.id;
  await send("put", path + "/content", { body, match: created.body.version }).expect(202);
  const mapped = await until(() => send("get", path), ["MAPPING_READY", "FAILED", "REJECTED"]);
  assert.equal(mapped.status, "MAPPING_READY");
  await send("post", "imports/preview", { match: mapped.version,
    body: { importId: mapped.id, mapping: mapping.map((field, columnIndex) => ({ columnIndex, field })) } }).expect(202);
  const ready = await until(() => send("get", path), ["READY", "FAILED", "REJECTED"]);
  assert.equal(ready.status, "READY");
  return { path, ready };
}

export async function review(send, source, policy = "ALL_ROWS") {
  const { body } = await send("get", source.path + "/commit-review").expect(200);
  const request = { match: body.previewVersion, key: randomUUID(),
    body: { reviewVersion: body.reviewVersion, policy, excludedCount: body.warningCount + body.rejectedCount, acknowledged: true } };
  return { path: source.path + "/commit", request, response: body };
}
