import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout } from "node:timers/promises";
import { URL, URLSearchParams } from "node:url";
import { seal } from "../../apps/api/dist/owner-auth/crypto.js";
import { startStaffDelivery } from "../../apps/api/dist/employees/delivery.js";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";

const fromDatabase = createRequire(new URL("../../packages/database/package.json", import.meta.url));
const fromPostgres = createRequire(fromDatabase.resolve("@testcontainers/postgresql"));
const fromApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
const supertest = fromApi("supertest");

export function employeesFixture() {
  const tenants = new Set();
  return { tenants, options: { employeePolicy: { entitled: tenant => tenants.has(tenant) },
    rolePolicy: async () => ({ administerRoles: true, manageBranches: true, useOperationalPermissions: true, approvalUnitCodes: ["EA"] }) } };
}

export async function workspace(context, fixture, label) {
  const { db, session } = context;
  const tenant = randomUUID(), owner = await session();
  await db.query("INSERT INTO tenants(id,display_name) VALUES($1,$2)", [tenant, label]);
  await db.query("INSERT INTO fixture_tenant(id,label) VALUES($1,$2)", [tenant, label]);
  await seedBrowserMember(context, tenant, owner, "OWNER");
  fixture.tenants.add(tenant);
  return { tenant, owner };
}

export async function verified(context, address) {
  const user = await context.session(undefined, false);
  await context.db.query("INSERT INTO user_verified_emails(id,user_id,address_digest,sealed_address) VALUES($1,$2,$3,$4)",
    [randomUUID(), user.userId, context.identity.staffRecipientDigest(address),
      seal(context.identity.keys.sealing, "verified-email", address)]);
  return user;
}

export function client(app, user, origin, starting = 2) {
  let context = starting;
  const http = supertest(app.getHttpServer());
  function send(method, path, body, { key = randomUUID(), version, workspace = context, csrf = user.csrf } = {}) {
    const request = http[method]("/api/v1/" + path).set("Origin", origin).set("X-Forwarded-Proto", "https")
      .set("Cookie", user.cookie).set("X-Workspace-Context-Version", String(workspace));
    if (version !== undefined) request.set("If-Match", '"' + version + '"');
    if (body !== undefined) request.set("X-CSRF-Token", csrf).set("Idempotency-Key", key).send(body);
    return request;
  }
  return { send, async select(member) {
    const response = await send("post", "me/active-context", { membershipId: member }, { version: context }).expect(200);
    context = response.body.contextVersion;
  } };
}

export async function branch(ctx, owner, tenant, label) {
  const { body } = await owner.send("post", "settings/branches",
    { code: label, name: label, initialLocation: { code: "STOCK", name: "Stock", kind: "IN_STORE" } }).expect(201);
  await ctx.db.query("INSERT INTO fixture_branch(id,tenant_id,code) VALUES($1,$2,$3)", [body.id, tenant, label]);
  return body.id;
}

export async function withMailbox(identity, run) {
  const { GenericContainer, Wait } = fromPostgres("testcontainers");
  const redis = await new GenericContainer("redis:7.4.8-alpine").withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/)).withStartupTimeout(60_000).start();
  try {
    assert.ok(["localhost", "127.0.0.1"].includes(redis.getHost()));
    const prefix = "m0209-" + randomUUID(), messages = new Map(), simulation = { reject: false };
    const connection = { host: "127.0.0.1", port: redis.getMappedPort(6379), maxRetriesPerRequest: null };
    const start = () => startStaffDelivery(identity, connection, prefix, async message => {
      if (simulation.reject) throw new Error("Synthetic mailbox unavailable");
      if (!messages.has(message.key)) messages.set(message.key, { email: message.email, url: message.url });
    });
    async function message(tenant, invite) {
      const key = tenant + ":" + invite;
      for (let i = 0; i < 100 && !messages.has(key); i++) await setTimeout(100);
      const value = messages.get(key);
      assert.ok(value, "Synthetic mailbox received the invitation");
      return value;
    }
    return await run({ start, message, simulation, messages });
  } finally { await redis.stop(); }
}

export function proofFrom(message) {
  const fragment = new URL(message.url).hash;
  const values = new URLSearchParams(fragment.slice(1));
  return { workspaceId: values.get("workspace"), proof: values.get("proof") };
}

export async function waitForDelivery(read, expected) {
  for (let i = 0; i < 100; i++) {
    const response = await read();
    if (response.status === 200 && response.body.deliveryStatus === expected) return response.body;
    assert.ok([200, 503].includes(response.status), "Unexpected invitation status " + response.status);
    await setTimeout(100);
  }
  throw new Error("Timed out waiting for " + expected);
}
