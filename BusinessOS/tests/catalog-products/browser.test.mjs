import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { withWorkspaceBrowser, seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { caller, merchant, policies } from "./fixture.mjs";

const flags = {
  BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI: "1", BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI: "1",
};
const path = "/workspaces/products";

test("M03.02 Chromium product draft, variants, activation and archive", { timeout: 165_000 }, t =>
  withWorkspaceBrowser(t, { path, flags, ...policies }, async (fixture, open) => {
    const account = await fixture.session();
    const page = await open(account);
    const origin = new URL(page.url()).origin;
    const owner = await merchant(fixture, origin, "Tenant A");
    const ownPage = await open(owner.session);
    const button = name => ownPage.getByRole("button", { name, exact: true });
    const field = name => ownPage.getByLabel(name, { exact: true });
    await button("Add product").press("Enter");
    assert.equal(await field("Product name").evaluate(element => element === document.activeElement), true);
    await field("Product name").fill("Clay bowl");
    await field("Variant name").fill("Small");
    await field("SKU").fill("bowl-small");
    await button("Add variant").click();
    await field("Variant name").nth(1).fill("Large");
    await field("SKU").nth(1).fill("bowl-large");
    await button("Save draft").click();
    await ownPage.getByText("Product draft saved.", { exact: true }).waitFor();
    await button("Activate product").click();
    await ownPage.getByRole("alert").filter({ hasText: "Enter required attributes before activating a variant." }).waitFor();
    for (const details of await ownPage.getByText("Attributes and stock settings", { exact: true }).all()) await details.click();
    const widths = ownPage.getByLabel(/Width \(cm\)/);
    await widths.nth(0).fill("24");
    await widths.nth(1).fill("18");
    await field("One-piece stock").nth(1).check();
    await button("Activate product").click();
    await ownPage.getByText("Active product saved.", { exact: true }).waitFor();
    for (const width of [1920, 768, 390, 320]) {
      await ownPage.setViewportSize({ width, height: 900 });
      assert.equal(await ownPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "No overflow at " + width);
    }
    if (process.env.M0302_EVIDENCE_DIR) {
      await ownPage.screenshot({ path: resolve(process.env.M0302_EVIDENCE_DIR, "products-mobile.png"), fullPage: true });
      await ownPage.setViewportSize({ width: 1920, height: 960 });
      await ownPage.screenshot({ path: resolve(process.env.M0302_EVIDENCE_DIR, "products-desktop.png"), fullPage: true });
    }
    await Promise.all([
      ownPage.waitForEvent("dialog").then(dialog => dialog.accept()),
      button("Archive product").click(),
    ]);
    await ownPage.getByText("Product archived.", { exact: true }).waitFor();
    assert.equal(await field("Product name").isDisabled(), true);
    assert.equal(await field("SKU").count(), 2);
    await field("Find by product, variant or SKU").fill("bowl-small");
    await button("Search products").click();
    await button("Open Clay bowl").waitFor();

    const member = await fixture.session();
    await seedBrowserMember(fixture, owner.tenantId, member, "MEMBER");
    const denied = await open(member);
    await denied.getByRole("alert").filter({ hasText: /workspace access/ }).waitFor();
    assert.equal(await denied.getByText("Clay bowl").count(), 0);
    await caller(fixture.app, origin, member)("get", "products").expect(403);
    t.diagnostic("Owner lifecycle, validation recovery, staff denial and reflow at 1920, 768, 390 and 320 CSS pixels passed.");
  }));
