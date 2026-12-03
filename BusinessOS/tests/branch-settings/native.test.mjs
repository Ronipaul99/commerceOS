import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { URL } from "node:url";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";

const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const supertest = requireApi("supertest");
const origin = "https://workspace.example.test";
const root = "settings/branches";

function browser(app, session) {
  const http = supertest(app.getHttpServer());
  let contextVersion;
  const send = (method, path, body, { key = randomUUID(), match, csrf = session.csrf } = {}) => {
    const req = http[method]("/api/v1/" + path).set("Origin", origin).set("X-Forwarded-Proto", "https").set("Cookie", session.cookie);
    if (contextVersion !== undefined) req.set("X-Workspace-Context-Version", String(contextVersion));
    if (match !== undefined) req.set("If-Match", '"' + match + '"');
    if (body !== undefined) req.set("Idempotency-Key", key).set("X-CSRF-Token", csrf).send(body);
    return req;
  };
  return {
    send,
    async open(membershipId) {
      const selected = await send("post", "me/active-context", { membershipId }, { match: contextVersion ?? 1 }).expect(200);
      contextVersion = selected.body.contextVersion;
    },
    stale: () => { contextVersion--; },
  };
}

const branchInput = (code, name) => ({ code, name, initialLocation: { code: "PRIMARY", name: "Primary location", kind: "IN_STORE" } });

test("M02.03 local branch configuration, same-branch links, grants and replay", { timeout: 155_000 }, async t => {
  const entitled = new Set();
  const assignments = new Map();
  await withWorkspaceFixture({ origin, branchPolicy: async (_tx, tenant, membership) => ({
    canManage: entitled.has(tenant), branchIds: assignments.get(membership) ?? [],
  }) }, async ({ app, db, session, ensureUnavailable, version }) => {
    const owner = await session(), staff = await session(undefined, false);
    const ownerBrowser = browser(app, owner), cashier = browser(app, staff);
    const a = (await ownerBrowser.send("post", "tenants", { displayName: "Tenant A" }).expect(201)).body;
    const b = (await ownerBrowser.send("post", "tenants", { displayName: "Tenant B" }).expect(201)).body;
    await ownerBrowser.open(a.membership.id);
    const first = branchInput("BR-A1", "Tenant A main branch");
    await ownerBrowser.send("post", root, first).expect(403);
    entitled.add(a.tenant.id);
    entitled.add(b.tenant.id);
    await ownerBrowser.send("post", root, first, { csrf: "invalid" }).expect(403);
    const key = randomUUID();
    const simultaneous = await Promise.all(Array.from({ length: 4 }, () => ownerBrowser.send("post", root, first, { key }).expect(201)));
    const branchOne = simultaneous[0].body;
    assert.equal(branchOne.isDefault, true);
    assert.equal(branchOne.primaryLocationId, branchOne.fulfillmentOriginId);
    for (const result of simultaneous) assert.deepEqual(result.body, branchOne);
    await ownerBrowser.send("post", root, { ...first, name: "Other name" }, { key }).expect(409);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM branch_settings_audit WHERE action='BRANCH_CREATED'")).rows[0].n, 1);
    const branchTwo = (await ownerBrowser.send("post", root, branchInput("BR-A2", "Tenant A second branch")).expect(201)).body;
    const branchPath = root + "/" + branchTwo.id;
    const warehouse = (await ownerBrowser.send("post", branchPath + "/locations", {
      code: "WAREHOUSE", name: "Warehouse", kind: "WAREHOUSE",
    }).expect(201)).body;
    const settings = {
      name: branchTwo.name, status: "ACTIVE", primaryLocationId: warehouse.id, fulfillmentOriginId: warehouse.id,
      operatingHours: null, hoursTimezone: null,
    };
    const configured = (await ownerBrowser.send("put", branchPath, settings, { match: branchTwo.version }).expect(200)).body;
    assert.equal(configured.primaryLocationId, warehouse.id);
    assert.equal(configured.fulfillmentOriginId, warehouse.id);
    assert.equal(configured.operatingHours, null);
    await ownerBrowser.send("put", branchPath, settings, { match: branchTwo.version }).expect(409);
    const register = (await ownerBrowser.send("post", branchPath + "/registers", {
      code: "POS-01", name: "Cashier register", stockLocationId: warehouse.id,
    }).expect(201)).body;
    await ownerBrowser.send("post", branchPath + "/locations/" + warehouse.id + "/remove", {}, { match: warehouse.version }).expect(409);
    await ownerBrowser.send("post", branchPath + "/actions/remove", {}, { match: configured.version }).expect(409);
    await ownerBrowser.send("post", root + "/" + branchOne.id + "/actions/remove", {}, { match: branchOne.version }).expect(409);
    const selected = (await ownerBrowser.send("post", branchPath + "/actions/set-default", {}, { match: configured.version }).expect(200)).body;
    assert.equal(selected.isDefault, true);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM branches WHERE tenant_id=$1 AND is_default", [a.tenant.id])).rows[0].n, 1);
    const removed = await ownerBrowser.send("post", branchPath + "/registers/" + register.id + "/remove", {}, { match: register.version }).expect(200);
    assert.equal(removed.body.id, register.id);
    await ownerBrowser.send("post", branchPath + "/registers", { code: "POS-02", name: "Register", stockLocationId: warehouse.id }).expect(201);
    await ownerBrowser.send("post", branchPath + "/registers", { code: "CROSS", name: "Mismatch", stockLocationId: branchOne.primaryLocationId }).expect(404);
    await ownerBrowser.send("post", branchPath + "/registers", { code: "EXTRA", name: "Bad fields", stockLocationId: warehouse.id, tenantId: b.tenant.id }).expect(400);

    await ownerBrowser.open(b.membership.id);
    const bBranch = (await ownerBrowser.send("post", root, branchInput("BR-B1", "Tenant B branch")).expect(201)).body;
    await ownerBrowser.send("get", branchPath).expect(404);
    await ownerBrowser.open(a.membership.id);
    const firstPage = (await ownerBrowser.send("get", root + "?limit=1").expect(200)).body;
    assert.equal(firstPage.items.length, 1);
    assert.ok(firstPage.nextCursor);
    const secondPage = (await ownerBrowser.send("get", root + "?cursor=" + firstPage.nextCursor).expect(200)).body;
    assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);
    await ownerBrowser.send("get", branchPath + "/locations?cursor=" + firstPage.nextCursor).expect(400);
    await ownerBrowser.send("post", branchPath + "/registers", { code: "FOREIGN", name: "Mismatch", stockLocationId: bBranch.primaryLocationId }).expect(404);
    await assert.rejects(db.query("INSERT INTO cash_registers(id,tenant_id,branch_id,stock_location_id,code,name) VALUES($1,$2,$3,$4,'FOREIGN','Fixture')",
      [randomUUID(), a.tenant.id, branchTwo.id, bBranch.primaryLocationId]), { code: "23503" });

    const staffMembership = randomUUID();
    await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'MEMBER',now())",
      [staffMembership, a.tenant.id, staff.userId]);
    assignments.set(staffMembership, [branchTwo.id, bBranch.id]);
    await cashier.open(staffMembership);
    const own = (await cashier.send("get", root).expect(200)).body;
    assert.deepEqual(own.items.map(row => row.id), [branchTwo.id]);
    assert.equal(own.canManage, false);
    await cashier.send("get", root + "/" + branchOne.id + "/registers").expect(404);
    assert.equal((await cashier.send("get", branchPath + "/registers").expect(200)).body.items.length, 1);
    const before = (await db.query("SELECT count(*)::int AS n FROM branch_settings_audit")).rows[0].n;
    await cashier.send("post", root + "/" + branchOne.id + "/registers", { code: "DENIED", name: "Denied", stockLocationId: branchOne.primaryLocationId }).expect(403);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM branch_settings_audit")).rows[0].n, before);
    entitled.delete(a.tenant.id);
    await ownerBrowser.send("post", root, first, { key }).expect(403);
    const readOnlyOwner = (await ownerBrowser.send("get", root).expect(200)).body;
    assert.equal(readOnlyOwner.items.length, 2);
    assert.equal(readOnlyOwner.canManage, false);
    entitled.add(a.tenant.id);

    const start = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => ownerBrowser.send("get", root).expect(200)));
    t.diagnostic("PostgreSQL " + version + ", 8 concurrent directory reads completed in " + (performance.now() - start).toFixed(1) + " ms");
    ownerBrowser.stale();
    await ownerBrowser.send("get", root).expect(409);
    ensureUnavailable(true);
    try { await cashier.send("get", root).expect(503); }
    finally { ensureUnavailable(false); }
  });
});
