import { randomUUID } from "node:crypto";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "./browser-fixture.mjs";
import { setup, seed } from "../transfers/fixture.mjs";
import { configuration } from "../catalog-media/fixture.mjs";
import { evidenceFixture, verifyContact } from "../onboarding/fixtures.mjs";
import { merchantFixture } from "../merchant-export/fixtures.mjs";
import { authority } from "../imports/fixtures.mjs";
import { employeesFixture } from "../employees/fixtures.mjs";

const flags = Object.fromEntries(["BRANCH_SETTINGS", "ROLE_ADMIN", "PROFILE", "ONBOARDING", "IMPORTS", "IMPORT_COMMIT",
  "EMPLOYEES", "AUDIT_HISTORY", "MERCHANT_EXPORT", "CATALOG_TAXONOMY", "CATALOG_PRODUCTS", "CATALOG_MEDIA", "PRICING",
  "INVENTORY", "RESERVATIONS", "ADJUSTMENTS", "COUNTS", "TRANSFERS", "STOCK_MONITOR"].map(name => ["BUSINESSOS_" + name + "_FIXTURE_UI", "1"]));
flags.BUSINESSOS_STAGE_GOOGLE_AUTH = "0";
flags.BUSINESSOS_UI_REVIEW = "1";

// Shared by the connected route test and the opt-in, disposable desktop preview.
export async function withConnectedWorkspace(t, interactive, run) {
  const inventory = setup(), onboarding = evidenceFixture(), merchant = merchantFixture(), employees = employeesFixture();
  const locations = new Map(), monitors = new Map();
  inventory.inventory.counts = { enabled: t => locations.has(t), accepting: () => true, locations: t => locations.get(t) ?? [] };
  inventory.inventory.monitor = { pageSize: 2, intervalSeconds: 30, tenants: () => [...monitors.keys()],
    accepting: () => true, locations: t => monitors.get(t) ?? [] };
  await withWorkspaceBrowser(t, { path: "/workspaces", flags, interactive, ...onboarding.options, ...merchant.options, ...configuration(),
    ...inventory, auditPolicy: merchant.options.auditPolicy, employeePolicy: employees.options.employeePolicy,
    profilePolicy: onboarding.options.profilePolicy }, async (fixture, open) => {
    const start = await open(await fixture.session());
    const origin = new URL(start.url()).origin;
    const a = await seed(fixture, inventory, "Tenant A", origin);
    const { tenantId, membershipId, position } = a;
    await verifyContact(fixture, a.session, "owner@example.test");
    merchant.tenants.add(tenantId);
    merchant.exports.add(tenantId);
    merchant.fixture.authorities.set(tenantId, authority());
    employees.tenants.add(tenantId);
    onboarding.grants.set(membershipId, { read: true, propose: true, submitProtected: true, review: false, reviewProtected: false, viewProtectedIndicators: true });
    onboarding.tenants.set(tenantId, { sku: a.id, revision: 1 });
    locations.set(tenantId, [{ ...position, branchLabel: "Main", locationLabel: "Primary", policyVersion: 1, maxLines: 25,
      secondCount: false, zeroStockVariantIds: [a.second], counters: { [a.picker.id]: "Counter" }, reviewers: [a.member] }]);
    monitors.set(tenantId, [{ ...position, label: "Main / Primary", investigators: [a.member] }]);
    a.add();
    await a.post({ quantity: "25" }).expect(201);
    // Active stock and editable onboarding have different lifecycle requirements.
    const draft = randomUUID(), draftMember = randomUUID();
    await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A Setup')", [draft]);
    await fixture.db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'OWNER',now())",
      [draftMember, draft, a.session.userId]);
    onboarding.tenants.set(draft, { sku: randomUUID(), revision: 1 });
    onboarding.grants.set(draftMember, onboarding.grants.get(membershipId));
    merchant.fixture.authorities.set(draft, authority());
    merchant.tenants.add(draft);
    inventory.allowed.add(draft);
    employees.tenants.add(draft);
    const page = await open(a.session);
    await start.context().close();
    await run({ fixture, open, a, page });
  });
}
