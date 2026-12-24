import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { withConnectedWorkspace } from "./connected-fixture.mjs";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const link = (p, name) => p.getByRole("link", { name, exact: true });
const navigation = p => p.getByRole("navigation", { name: "Business navigation" });

test("Business Web connected workspace navigation and role isolation", { timeout: 200000 }, async t => {
  await withConnectedWorkspace(t, false, async ({ fixture, open, a, page }) => {
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => {
      if (r.status() >= 400 && new URL(r.url()).pathname.startsWith("/api/v1/")) {
        t.diagnostic(r.status() + " " + new URL(r.url()).pathname);
      }
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const size = width => page.setViewportSize({ width, height: 960 });
    const capture = async name => {
      const width = page.viewportSize().width;
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), name + " overflow at " + width);
      if (process.env.NAV_SCREENSHOTS) {
        await mkdir(process.env.NAV_SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: resolve(process.env.NAV_SCREENSHOTS, name + "-" + width + ".png") });
      }
    };
    const checkScreen = async name => {
      for (const width of [320, 768, 1440]) {
        await size(width);
        assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
          name + " overflow at " + width);
      }
      await capture(name);
    };
    const nav = navigation(page);
    await size(1440);
    await page.getByRole("region", { name: "Current workspace" }).getByRole("heading", { name: "Tenant A" }).waitFor();
    await page.getByText("Review low stock", { exact: false }).first().waitFor();
    await page.getByRole("region", { name: "Stock overview" }).getByRole("link", { name: /^Low stock/ }).waitFor();
    assert.equal(await nav.getByRole("button").count(), 7);
    for (const width of [1920, 1280, 768, 430, 390, 320, 1440]) {
      await size(width);
      await capture("workspace");
    }
    await button(page,"Create").click();
    await link(page,"Product").waitFor();
    await capture("create-menu");
    await page.keyboard.press("Escape");
    await button(page,"Notifications").click();
    await page.getByRole("dialog",{name:"Notifications"}).waitFor();
    await capture("notifications");
    await page.keyboard.press("Escape");
    await button(page,"Workspace menu").click();
    await button(page,"Tenant A Setup").waitFor();
    await capture("workspace-switcher");
    await page.keyboard.press("Escape");
    await button(page,"Branch stock views").click();
    await capture("branch-menu");
    await page.keyboard.press("Escape");
    await button(page,"Your account").click();
    await capture("account-menu");
    await page.keyboard.press("Escape");
    assert.equal(await nav.locator('[aria-disabled=true]').filter({ hasText: "Orders" }).count(), 1);
    assert.equal(await nav.locator('a[href*="orders"]').count(), 0);
    await button(page, "Collapse sidebar").click();
    await capture("collapsed");
    await button(nav, "Operations").click();
    await link(nav, "Stock transfers").waitFor();
    await link(nav, "Product Catalog").click();
    await button(page, "Open Clay bowl").waitFor();
    await button(nav, "Operations").click();
    await link(nav, "Stock monitoring").waitFor();
    assert.equal(await nav.locator('[aria-current=page]').innerText(), "Product Catalog");
    await checkScreen("products");
    const related = page.locator("main summary").filter({ hasText: "Related tasks" });
    await related.press("Enter");
    await link(page, "Edit categories").waitFor();
    await page.keyboard.press("Escape");
    await link(page, "Edit categories").waitFor({ state: "hidden" });
    assert.ok(await related.evaluate(el => el.matches(":focus-visible")));
    for (const width of [390, 1440]) {
      await size(width);
      const primary = await button(page, "Add product").boundingBox();
      assert.ok(primary && primary.y >= 0 && primary.y < 300, "Product creation visible before scrolling");
    }
    await button(page,"Add product").click();
    await page.getByLabel("Product name",{exact:true}).waitFor();
    await checkScreen("add-product");
    await button(page,"Cancel").click();
    await button(page, "Open Clay bowl").click();
    await link(page, "Stock for BOWL").waitFor();
    await checkScreen("product-detail");
    await button(page,"Variants").click();
    await capture("variants");
    await button(page,"Add variant").click();
    await capture("add-variant");
    await page.keyboard.press("Escape");
    await link(page, "Stock for BOWL").click();
    await page.getByRole("heading", { name: "Stock balances" }).waitFor();
    await link(nav, "Stock monitoring").waitFor();
    await link(nav, "Stock transfers").waitFor();
    await button(page, "Refresh stock").waitFor();
    await page.getByText("Updating stock view...", { exact: true }).waitFor({ state: "hidden" });
    await button(page,"Stock history").click();
    await page.getByRole("heading", { name: "Movement history / BOWL", exact: true }).waitFor();
    await capture("stock-history");
    await button(page,"Stock balances").click();
    const branch = page.getByRole("combobox", { name: "Branch", exact: true });
    if (await branch.inputValue() !== a.position.branchId) await branch.selectOption(a.position.branchId);
    await link(page, "Review reorder point").waitFor();
    await size(390);
    await capture("inventory");
    await checkScreen("inventory");
    await link(page, "Review reorder point").click();
    await page.getByText("Selected in inventory").waitFor();
    const input = page.getByLabel("Reorder point for BOWL", { exact: true });
    await input.fill("25");
    page.once("dialog", dialog => dialog.dismiss());
    await button(nav,"Sell").click();
    await link(nav, "Product Catalog").click();
    assert.equal(await input.inputValue(), "25");
    await input.press("Enter");
    await page.getByText("Reorder point saved.", { exact: true }).waitFor();
    await button(page, "Low stock").click();
    await page.getByRole("heading", { name: "BOWL / KG" }).waitFor();
    await checkScreen("monitor");
    await page.getByRole("link", { name: "Switch workspace, Tenant A", exact: true }).click();
    const low = page.getByRole("region", { name: "Stock overview" }).getByRole("link", { name: /Low stock.*BOWL/ });
    await low.waitFor();
    await capture("stock-alert");
    await low.click();
    await page.getByRole("heading", { name: "BOWL / KG" }).waitFor();
    await link(nav, "Stock monitoring").waitFor();
    for (const [label, heading] of [["Stock holds", "Available stock"], ["Stock adjustments", "Stock position"],
      ["Stock counts", "Counts"], ["Stock transfers", "Transfers"]]) {
      await link(nav, label).click();
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      await link(nav, "Stock monitoring").waitFor();
      assert.equal(await nav.locator('[aria-current=page]').innerText(), label);
      await checkScreen(label.toLowerCase().replace(" ", "-"));
      if (label === "Stock transfers") {
        await button(page, "Use route").first().click();
        await page.getByRole("heading", { name: "Request stock", exact: true }).waitFor();
        await page.getByLabel("BOWL quantity (KG)", { exact: true }).waitFor();
        await checkScreen("transfer-request");
      }
    }
    await button(page, "Find a page").click();
    await capture("search");
    const search = page.getByRole("searchbox", { name: "Search pages" });
    await search.fill("nothing matches this");
    await page.getByText(/No matching pages/).waitFor();
    await search.fill("attributes");
    await search.press("Enter");
    await page.getByText("Tenant A category", { exact: true }).first().waitFor();
    await checkScreen("categories");
    await size(390);
    const toggle = button(page, "Open navigation");
    await toggle.focus();
    await toggle.press("Enter");
    await button(nav, "Operations").click();
    await link(nav, "Inventory").waitFor();
    await capture("drawer");
    await page.keyboard.press("Escape");
    assert.ok(await toggle.evaluate(el => el.matches(":focus-visible")));
    await toggle.click();
    await button(nav, "Workforce").click();
    await link(nav, "Employees").click();
    await button(page, "Add employee").waitFor();
    await page.getByRole("dialog", { name: "Workspace navigation" }).waitFor({ state: "hidden" });
    await checkScreen("team");
    await button(nav, "Administration").click();
    await link(nav, "Import Center").click();
    await page.getByRole("heading", { name: "Upload a spreadsheet" }).waitFor();
    await checkScreen("imports");

    await link(nav, "Business profile").click();
    await page.getByRole("heading", { name: "Effective profile" }).waitFor();
    await checkScreen("profile");
    await link(nav, "Branches and locations").click();
    await button(page, "Open Tenant A MAIN").waitFor();
    await checkScreen("branches");
    await link(nav, "Audit history").click();
    await page.getByRole("button", { name: /apply filters/i }).first().waitFor();
    await checkScreen("audit-history");
    await link(nav, "Data and privacy").click();
    await button(page, "Request export").waitFor();
    await checkScreen("privacy");
    await button(nav, "Workforce").click();
    await link(nav, "Roles and permissions").click();
    await page.getByRole("heading", { name: "Assignments", exact: true }).waitFor();
    await checkScreen("roles");
    await button(nav, "Administration").click();
    await link(nav, "Activation record").click();
    await page.getByRole("heading", { name: "Workspace activation record" }).waitFor();
    await page.locator('main[aria-busy="false"]').waitFor();
    await button(page,"Workspace menu").click();
    await button(page,"Tenant A Setup").click();
    await page.getByRole("link", { name: "Switch workspace, Tenant A Setup" }).waitFor();
    await page.getByRole("progressbar", { name: "Guided setup" }).waitFor();
    await checkScreen("draft-workspace");
    await page.getByRole("link", { name: /Workspace setup Continue onboarding/ }).click();
    const tradeName = page.getByLabel("Trade name", { exact: true });
    await tradeName.fill("Tenant A Setup");
    await checkScreen("onboarding");
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("link", { name: "Switch workspace, Tenant A Setup" }).click();
    await page.getByRole("heading", { name: "Your workspaces" }).waitFor();
    assert.deepEqual(errors, []);
    await checkScreen("manage-workspaces");
    await page.goto(new URL("/account", page.url()).href);
    await page.locator("#account-sign-out").waitFor();
    await checkScreen("my-account");
    await page.goto(new URL("/workspaces#workspace-list", page.url()).href);
    await button(page, "Refresh workspaces").waitFor();
    const other = randomUUID();
    await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant B')", [other]);
    await fixture.db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,'MEMBER',now())",
      [randomUUID(), other, a.session.userId]);
    await button(page, "Refresh workspaces").click();
    await button(page, "Open Tenant B").click();
    await page.getByRole("link", { name: "Switch workspace, Tenant B" }).waitFor();
    await button(page, "Find a page").click();
    const dialog = page.getByRole("dialog", { name: "Find a page" });
    for (const name of ["Product Catalog", "Employees", "Import Center", "Stock monitoring", "Stock transfers", "Audit history"]) {
      assert.equal(await link(dialog, name).count(), 0, name);
    }
    assert.equal(await link(dialog, "Roles and permissions").count(), 1);
    const operator = await open(a.manager);
    await operator.setViewportSize({ width: 1280, height: 840 });
    operator.setDefaultTimeout(12000);
    await operator.getByRole("link", { name: "Switch workspace, Tenant A" }).waitFor();
    await button(navigation(operator), "Operations").click();
    await link(navigation(operator), "Stock monitoring").waitFor();
    assert.equal(await link(navigation(operator), "Product Catalog").count(), 0);
    assert.deepEqual(errors, []);
    t.diagnostic("Seven groups, integrated navigation, low stock, draft protection, keyboard, workspace change and member access checked.");
  });
});
