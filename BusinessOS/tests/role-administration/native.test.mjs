import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { URL } from "node:url";
import { CookieAuth } from "../../apps/api/dist/security/http.js";
import { RequireScope, requireExecutionContext } from "../../apps/api/dist/http/scoped.js";
import { RoleAdministrationService } from "../../apps/api/dist/role-administration/service.js";
import { workspaceRead } from "../../apps/api/dist/workspaces/service.js";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";

const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const { Controller, Get, Inject, Param, Req } = requireApi("@nestjs/common");
const supertest = requireApi("supertest");
const origin = "https://workspace.example.test";

function browser(app, actor) {
  const http = supertest(app.getHttpServer());
  let context = 1;
  const send = (method, path, body, { key = randomUUID(), version, csrf = actor.csrf, headers = {} } = {}) => {
    const request = http[method]("/api/v1/" + path).set("Origin", origin).set("X-Forwarded-Proto", "https").set("Cookie", actor.cookie)
      .set("X-Workspace-Context-Version", String(context));
    for (const [name, value] of Object.entries(headers)) request.set(name, value);
    if (version !== undefined) request.set("If-Match", '"' + version + '"');
    if (body !== undefined) request.set("X-CSRF-Token", csrf).set("Idempotency-Key", key).send(body);
    return request;
  };
  return { send, async select(membershipId) {
    context = (await send("post", "me/active-context", { membershipId }, { version: context }).expect(200)).body.contextVersion;
  } };
}

const roleInput = (membershipId, branchId, manager = false) => ({
  membershipId, branchId, roleCode: manager ? "BRANCH_MANAGER_STOCK" : "CASHIER_SALES", roleRevision: 1,
  maxApprovalQuantity: manager ? "10.500001" : null, approvalUnitCode: manager ? "FIXTURE_UNIT" : null,
});
const initialBranch = code => ({ code, name: code, initialLocation: { code: "MAIN", name: "Stock", kind: "WAREHOUSE" } });

function fixtureProbe() {
  const operations = new Map();
  const state = { database: undefined, beforeOperation: async () => {} };
  class Probe {
    constructor(roles) { this.roles = roles; }
    async run(request, action) {
      const scope = requireExecutionContext(request).auth;
      const attributes = operations.get(action);
      assert.ok(attributes, "Use only predefined fixture operations");
      await state.beforeOperation(action);
      await state.database.transaction(tx => this.roles.authorizeOperation(tx, scope, attributes));
      return { allowed: true };
    }
  }
  Controller("api/v1/role-fixture")(Probe);
  CookieAuth()(Probe);
  RequireScope(workspaceRead)(Probe);
  Inject(RoleAdministrationService)(Probe, undefined, 0);
  const descriptor = Object.getOwnPropertyDescriptor(Probe.prototype, "run");
  Get(":action")(Probe.prototype, "run", descriptor);
  Req()(Probe.prototype, "run", 0);
  Param("action")(Probe.prototype, "run", 1);
  return { Probe, operations, state };
}

test("M02.04 grant/revoke, actor x action x branch matrix, nested fields and stale authorization", { timeout: 170_000 }, async t => {
  const fixture = fixtureProbe();
  let operational = true;
  let manage = true;
  await withWorkspaceFixture({ origin, probes: [fixture.Probe], rolePolicy: async () => ({
    administerRoles: manage, manageBranches: true, useOperationalPermissions: operational, approvalUnitCodes: ["FIXTURE_UNIT"],
  }) }, async ({ app, db, dbPort, session, version, ensureUnavailable }) => {
    fixture.state.database = dbPort;
    const ownerSession = await session(), owner = browser(app, ownerSession);
    const workspace = async label => (await owner.send("post", "tenants", { displayName: label }).expect(201)).body;
    const a = await workspace("Tenant A"), b = await workspace("Tenant B");
    await owner.select(b.membership.id);
    const b1 = (await owner.send("post", "settings/branches", initialBranch("B1")).expect(201)).body;
    await owner.select(a.membership.id);
    const a1 = (await owner.send("post", "settings/branches", initialBranch("A1")).expect(201)).body;
    const a2 = (await owner.send("post", "settings/branches", initialBranch("A2")).expect(201)).body;
    async function member(tenant = a.tenant.id) {
      const actor = await session(undefined, false), id = randomUUID(), client = browser(app, actor);
      await db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'MEMBER',now())", [id, tenant, actor.userId]);
      await client.select(id);
      return { id, actor, client };
    }
    const cashier = await member(), manager = await member(), both = await member(), outsider = await member(b.tenant.id), unassigned = await member();
    const standard = browser(app, await session(ownerSession.userId, false));
    await standard.select(a.membership.id);
    const grant = (input, options = {}) => owner.send("post", "role-assignments", input, { version: 1, ...options });
    const sample = roleInput(cashier.id, a1.id);
    const rolePage = await owner.send("get", "roles?limit=1").expect(200);
    assert.ok(rolePage.body.nextCursor);
    assert.equal((await owner.send("get", "roles?cursor=" + rolePage.body.nextCursor).expect(200)).body.items.length, 1);
    await owner.send("get", "role-assignments/members?cursor=" + rolePage.body.nextCursor).expect(400);
    await standard.send("get", "roles").expect(403);
    await standard.send("post", "role-assignments", sample, { version: 1 }).expect(403);
    await cashier.client.send("post", "role-assignments", roleInput(cashier.id, a1.id, true), { version: 1 }).expect(403);
    await grant(roleInput(a.membership.id, a1.id)).expect(403);
    await grant({ ...sample, roleCode: "OWNER" }).expect(400);
    await grant({ ...sample, roleCode: "PLATFORM_SUPERUSER" }).expect(400);
    await grant({ ...sample, extra: { branchId: b1.id } }).expect(400);
    await grant(sample, { headers: { "X-Tenant-Id": b.tenant.id } }).expect(400);
    await grant(sample, { csrf: "bad" }).expect(403);
    await grant(roleInput(outsider.id, a1.id)).expect(404);
    await grant(roleInput(cashier.id, b1.id)).expect(404);
    for (const value of ["0", "-1", "1.0000001", "100000000000000", "NaN"]) {
      await grant({ ...roleInput(manager.id, a2.id, true), maxApprovalQuantity: value }).expect(422);
    }
    await grant({ ...roleInput(manager.id, a2.id, true), approvalUnitCode: "FOREIGN_UNIT" }).expect(422);
    const key = randomUUID();
    const repeated = await Promise.all(Array.from({ length: 4 }, () => grant(sample, { key }).expect(201)));
    const cashierGrant = repeated[0].body;
    for (const response of repeated) assert.deepEqual(response.body, cashierGrant);
    assert.equal(repeated[0].headers.etag, '"1"');
    await grant(roleInput(cashier.id, a2.id), { key }).expect(409);
    await grant(sample, { version: 2 }).expect(409);
    const managerGrant = (await grant(roleInput(manager.id, a2.id, true)).expect(201)).body;
    await assert.rejects(db.query(
      `INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,
        created_by_membership_id,created_by_user_id)
        SELECT $1,tenant_id,membership_id,user_id,$2,role_code,role_revision,created_by_membership_id,created_by_user_id
        FROM role_assignments WHERE id=$3`, [randomUUID(), b1.id, cashierGrant.id],
    ), { code: "23503" });
    await grant(roleInput(both.id, a1.id)).expect(201);
    await grant(roleInput(both.id, a2.id, true), { version: 2 }).expect(201);
    assert.equal(managerGrant.maxApprovalQuantity, "10.500001");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM role_assignment_audit WHERE action='GRANTED'")).rows[0].n, 4);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM role_assignment_audit WHERE action='SELF_ELEVATION_DENIED'")).rows[0].n, 2);
    assert.equal((await db.query("SELECT version::int FROM tenant_memberships WHERE id=$1", [cashier.id])).rows[0].version, 2);

    const own = (await cashier.client.send("get", "me/permissions?limit=1").expect(200)).body;
    assert.equal(own.canManageRoles, false);
    assert.equal(own.membershipVersion, 2);
    assert.equal(own.items[0].branchId, a1.id);
    assert.equal((await cashier.client.send("get", "me/permissions?cursor=" + own.nextCursor).expect(200)).body.items.length, 3);
    await manager.client.send("get", "me/permissions?cursor=" + own.nextCursor).expect(400);
    assert.deepEqual((await outsider.client.send("get", "me/permissions").expect(200)).body.items, []);
    assert.deepEqual((await cashier.client.send("get", "settings/branches").expect(200)).body.items.map(item => item.id), [a1.id]);
    await owner.send("post", "settings/branches/" + a2.id + "/registers",
      { code: "REGISTER", name: "Register fixture", stockLocationId: a2.primaryLocationId }).expect(201);
    assert.equal((await manager.client.send("get", "settings/branches/" + a2.id + "/registers").expect(200)).body.items.length, 0);
    new Set(["stock", "sale"]).forEach(resource => {
      for (const [label, tenantId, branchId] of [["a1", a.tenant.id, a1.id], ["a2", a.tenant.id, a2.id], ["b1", b.tenant.id, b1.id]]) {
        const action = resource === "sale" ? "create" : "approve";
        fixture.operations.set(resource + "-" + label, { resource, action, fields: resource === "sale" ? ["registerId", "lines.quantity"] : ["requestId", "version"],
          object: { tenantId, branchId, activeRegister: true, makerId: ownerSession.userId, quantity: "10.500001", unitCode: "FIXTURE_UNIT" } });
      }
    });
    for (const [actor, allowed] of [[owner, []], [cashier, ["sale-a1"]], [manager, ["stock-a2"]], [both, ["sale-a1","stock-a2"]], [unassigned, []], [outsider, []]]) {
      for (const [name, request] of fixture.operations) {
        const client = actor.client ?? actor;
        request.object.shiftAssigneeId = actor.actor?.userId ?? ownerSession.userId;
        await client.send("get", "role-fixture/" + name).expect(allowed.includes(name) ? 200 : 403);
      }
    }
    const sale = fixture.operations.get("sale-a1");
    const stock = fixture.operations.get("stock-a2");
    sale.object.shiftAssigneeId = cashier.actor.userId;
    for (const [label, attributes] of [
      ["restricted", { ...sale, fields: ["lines.unitCostMinor"] }],
      ["nested", { ...sale, object: { ...sale.object, related: [{ tenantId: a.tenant.id, branchId: a2.id }] } }],
      ["cross-tenant-child", { ...sale, object: { ...sale.object, related: [{ tenantId: b.tenant.id, branchId: a1.id }] } }],
      ["unlisted", { ...sale, action: "refund" }],
    ]) {
      fixture.operations.set(label, attributes);
      await cashier.client.send("get", "role-fixture/" + label).expect(403);
    }
    for (const [label, override, expected] of [
      ["below", { quantity: "10.500000" }, 200], ["above", { quantity: "10.500002" }, 403],
      ["unit", { unitCode: "OTHER" }, 403], ["maker", { makerId: manager.actor.userId }, 403],
      ["missing-maker", { makerId: undefined }, 403],
    ]) {
      fixture.operations.set(label, { ...stock, object: { ...stock.object, ...override } });
      await manager.client.send("get", "role-fixture/" + label).expect(expected);
    }
    operational = false;
    await manager.client.send("get", "role-fixture/stock-a2").expect(403);
    operational = true;
    manage = false;
    await grant(sample, { key }).expect(403);
    manage = true;

    let release, entered;
    const waiting = new Promise(resolve => { entered = resolve; });
    const blocked = new Promise(resolve => { release = resolve; });
    fixture.state.beforeOperation = async action => { if (action === "sale-a1") { entered(); await blocked; } };
    const inFlight = cashier.client.send("get", "role-fixture/sale-a1").then(response => response);
    await waiting;
    const revokeKey = randomUUID();
    const revoke = () => owner.send("post", "role-assignments/" + cashierGrant.id + "/revoke",
      { reasonCode: "ACCESS_REMOVED" }, { version: 1, key: revokeKey }).expect(200);
    try {
      const revoked = await revoke();
      assert.equal(revoked.body.status, "REVOKED");
      assert.deepEqual((await revoke()).body, revoked.body);
    } finally { release(); }
    assert.equal((await inFlight).status, 409);
    fixture.state.beforeOperation = async () => {};
    await cashier.client.send("get", "role-fixture/sale-a1").expect(403);
    assert.deepEqual((await cashier.client.send("get", "me/permissions").expect(200)).body.items, []);
    await cashier.client.send("get", "settings/branches/" + a1.id + "/registers").expect(404);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM role_assignment_audit WHERE action='REVOKED'")).rows[0].n, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM role_assignments WHERE tenant_id=$1 AND role_code='CASHIER_SALES' AND status='ACTIVE'",
      [a.tenant.id])).rows[0].n, 1);
    const started = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => manager.client.send("get", "me/permissions").expect(200)));
    t.diagnostic("PostgreSQL " + version + ", 8 permission requests: " + (performance.now() - started).toFixed(1) + " ms");
    const { rows: [plan] } = await db.query(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id FROM role_assignments
       WHERE tenant_id=$1 AND membership_id=$2 AND branch_id=$3 AND status='ACTIVE'`, [a.tenant.id, manager.id, a2.id]);
    const actualPlan = plan["QUERY PLAN"][0];
    assert.equal(actualPlan.Plan["Actual Rows"], 1);
    t.diagnostic("Fixture grant lookup plan: " + actualPlan.Plan["Node Type"] + " in " + actualPlan["Execution Time"] + " ms");
    ensureUnavailable(true);
    try { await owner.send("get", "roles").expect(503); }
    finally { ensureUnavailable(false); }
  });
});

test("M02.04 additive migration preserves existing workspace and branch configuration", { timeout: 155_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "businessos-m0204-upgrade-"));
  try {
    await withDisposableServer(address => withCluster(address, async (_version, provision) => {
      const fixture = await provision();
      const database = pool(fixture.migrationUrl);
      try {
        const migrations = (await readdir(new URL("../../packages/database/fixtures/migrations/", import.meta.url), { withFileTypes: true }))
          .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
        const index = migrations.indexOf("20261203000300_role_administration");
        assert.ok(index > 0);
        await migrate(fixture, await stageMigrations(join(directory, "prior"), index));
        const tenant = randomUUID(), member = randomUUID(), user = randomUUID(), branch = randomUUID(), location = randomUUID();
        const client = await database.connect();
        try {
          await client.query("BEGIN");
          await client.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
          await client.query("INSERT INTO users(id,status) VALUES($1,'ACTIVE')", [user]);
          await client.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'OWNER',now())", [member, tenant, user]);
          await client.query("INSERT INTO branches(id,tenant_id,code,name,is_default,primary_location_id,fulfillment_origin_id) VALUES($1,$2,'A1','A1',true,$3,$3)", [branch, tenant, location]);
          await client.query("INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind) VALUES($1,$2,$3,'MAIN','Stock','WAREHOUSE')", [location, tenant, branch]);
          await client.query("COMMIT");
        } catch (error) { await client.query("ROLLBACK"); throw error; }
        finally { client.release(); }
        assert.equal((await database.query("SELECT to_regclass('public.role_assignments') AS existing")).rows[0].existing, null);
        await migrate(fixture);
        await migrate(fixture);
        await verifySchema(fixture);
        assert.equal((await database.query("SELECT is_default FROM branches WHERE tenant_id=$1 AND id=$2", [tenant, branch])).rows[0].is_default, true);
        assert.equal((await database.query("SELECT version FROM tenant_memberships WHERE tenant_id=$1 AND id=$2", [tenant, member])).rows[0].version, "1");
        assert.equal((await database.query("SELECT count(*)::int AS n FROM role_assignments")).rows[0].n, 0);
        assert.equal((await database.query("SELECT count(*)::int AS n FROM role_templates")).rows[0].n, 2);
      } finally { await database.end(); }
    }));
  } finally { await rm(directory, { recursive: true, force: true }); }
});
