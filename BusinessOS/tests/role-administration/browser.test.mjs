import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";

test("M02.04 connected browser assigns and revokes roles with a scoped staff view", { timeout: 190_000 }, async t => {
  await withWorkspaceBrowser(t, {
    path: "/workspaces/roles",
    flags: { BUSINESSOS_ROLE_ADMIN_FIXTURE_UI: "1" },
    rolePolicy: async () => ({ administerRoles: true, manageBranches: true, useOperationalPermissions: true, approvalUnitCodes: ["FIXTURE_UNIT"] }),
  }, async (fixture, open) => {
    const tenant = randomUUID(), branch1 = randomUUID(), branch2 = randomUUID();
    const owner = await fixture.session(), cashier = await fixture.session(undefined, false), manager = await fixture.session(undefined, false);
    await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
    await seedBrowserMember(fixture, tenant, owner, "OWNER");
    const cashierId = await seedBrowserMember(fixture, tenant, cashier, "MEMBER");
    const managerId = await seedBrowserMember(fixture, tenant, manager, "MEMBER");
    await fixture.dbPort.transaction(async tx => {
      for (const [branch, code] of [[branch1, "A1"], [branch2, "A2"]]) {
        const location = randomUUID();
        await tx.query("INSERT INTO branches(id,tenant_id,code,name,is_default,primary_location_id,fulfillment_origin_id) VALUES($1,$2,$3,$3,$4,$5,$5)",
          [branch, tenant, code, code === "A1", location]);
        await tx.query("INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind) VALUES($1,$2,$3,'MAIN','Stock','WAREHOUSE')",
          [location, tenant, branch]);
      }
    });
    const page = await open(owner);
    await page.getByText("No role assignments in this workspace.").waitFor();
    async function assign(member, role, branch, bounded = false) {
      await page.getByLabel("Member", { exact: true }).selectOption(member);
      await page.getByLabel("Role", { exact: true }).selectOption(role);
      await page.getByLabel("Branch", { exact: true }).selectOption(branch);
      if (bounded) {
        await page.getByLabel("Stock approval limit").fill("6.250001");
        await page.getByLabel("Approval unit").selectOption("FIXTURE_UNIT");
      }
      await page.getByRole("button", { name: "Review assignment" }).press("Enter");
      const confirmation = page.getByRole("dialog", { name: "Confirm role assignment" });
      await confirmation.waitFor();
      if (!bounded) {
        await page.keyboard.press("Escape");
        await confirmation.waitFor({ state: "hidden" });
        assert.equal((await fixture.db.query("SELECT count(*)::int AS n FROM role_assignments")).rows[0].n, 0);
        await page.getByRole("button", { name: "Review assignment" }).press("Enter");
      }
      await confirmation.getByRole("button", { name: "Assign role" }).press("Enter");
      await page.getByRole("status").filter({ hasText: "Role assigned." }).waitFor();
    }
    await assign(cashierId, "CASHIER_SALES", branch1);
    await assign(managerId, "BRANCH_MANAGER_STOCK", branch2, true);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
    }
    const staff = await open(cashier);
    await staff.getByText("Create sales", { exact: true }).waitFor();
    assert.equal(await staff.getByRole("heading", { name: "Assign a role" }).count(), 0);
    assert.equal(await staff.getByText("Approve stock requests", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Revoke Cashier — sales only" }).click();
    await page.getByRole("dialog", { name: "Confirm revocation" }).getByRole("button", { name: "Revoke role" }).click();
    await page.getByRole("status").filter({ hasText: "Role revoked." }).waitFor();
    await staff.getByRole("button", { name: "Reload permissions" }).click();
    await staff.getByText("No branch roles are assigned to you.").waitFor();
    assert.equal((await fixture.db.query("SELECT count(*)::int AS n FROM role_assignment_audit WHERE action IN ('GRANTED','REVOKED')")).rows[0].n, 3);
  });
});
