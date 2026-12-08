import { randomUUID } from "node:crypto";
import { commitFixture, client, setup } from "../import-commit/fixtures.mjs";

export function auditFixture() {
  const fixture = commitFixture(), tenants = new Set(), grants = new Map(), exports = new Set();
  return { fixture, tenants, grants, exports, options: { ...fixture.options, auditPolicy: {
    capture: tenant => tenants.has(tenant), read: tenant => tenants.has(tenant), export: tenant => exports.has(tenant),
    support: async (_tx, operator, ticket) => grants.get(operator + ":" + ticket),
  } } };
}

export async function tenant(context, fixture, label, origin) {
  const account = await setup(context, fixture.fixture, label);
  fixture.tenants.add(account.tenant);
  fixture.exports.add(account.tenant);
  const send = client(context.app, account.actor, origin);
  return { ...account, send };
}

export async function branch(context, account, code, name = code) {
  const { body } = await account.send("post", "settings/branches", {
    body: { code, name, initialLocation: { code: "MAIN", name: "Stock", kind: "IN_STORE" } },
  }).expect(201);
  await context.db.query("INSERT INTO fixture_branch(id,tenant_id,code) VALUES($1,$2,$3)", [body.id, account.tenant, code]);
  return body;
}

export function update(account, row, name, { key = randomUUID(), requestId = randomUUID() } = {}) {
  return account.send("put", "settings/branches/" + row.id, { match: row.version, key,
    body: { name, status: row.status, primaryLocationId: row.primaryLocationId, fulfillmentOriginId: row.fulfillmentOriginId,
      operatingHours: row.operatingHours, hoursTimezone: row.hoursTimezone } }).set("X-Request-Id", requestId);
}

export function currentRange() {
  return { from: new Date(Date.now() - 86400000).toISOString(), to: new Date(Date.now() + 86400000).toISOString() };
}

export const listPath = filters => "audit-logs?" + Object.entries(filters).map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
