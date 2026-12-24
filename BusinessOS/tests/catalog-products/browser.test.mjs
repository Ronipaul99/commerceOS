import process from "node:process";
import { URL } from "node:url";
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
    assert.equal(await field("Product name").evaluate(element => element === globalThis.document.activeElement), true);
    await field("Product name").fill("Clay bowl");
    await field("Variant name").fill("Small");
    await field("SKU").fill("bowl-small");
    await field("Barcode (optional)").fill("000240");
    await button("Add variant").click();
    await field("Variant name").nth(1).fill("Large");
    await field("SKU").nth(1).fill("bowl-large");
    await button("Generate barcode").press("Enter");
    const generated = await field("Barcode (optional)").nth(1).inputValue();
    assert.match(generated, /^AMV-[0-9A-F]{20}$/);
    assert.equal(await field("Barcode (optional)").nth(1).evaluate(input => input === globalThis.document.activeElement),true);
    assert.equal(await field("Barcode (optional)").first().inputValue(),"000240");
    if (process.env.M0302_EVIDENCE_DIR) {
      await ownPage.setViewportSize({ width: 1440, height: 960 });
      await ownPage.screenshot({ path: resolve(process.env.M0302_EVIDENCE_DIR, "product-ready-1440.png") });
    }
    await button("Create product draft").click();
    await ownPage.getByText("Product draft saved.", { exact: true }).waitFor();
    const review = button("Review barcodes for BOWL-SMALL");
    await review.click();
    const alternate = ownPage.getByRole("dialog").getByRole("textbox", { name: "Alternate manufacturer codes" });
    await alternate.waitFor();
    assert.equal(await alternate.evaluate(input => input === globalThis.document.activeElement),true);
    await alternate.fill("000240");
    await button("Save alternate codes").click();
    const warning = ownPage.getByRole("dialog").getByRole("alert");
    await warning.waitFor();
    assert.match(await warning.innerText(),/reserved/);
    assert.equal(await alternate.inputValue(),"000240");
    await alternate.fill("000241");
    await button("Save alternate codes").click();
    await ownPage.getByText("Alternate barcodes saved.",{exact:true}).waitFor();
    await review.click();
    assert.equal(await alternate.inputValue(),"000241");
    if (process.env.M0302_EVIDENCE_DIR) {
      await ownPage.screenshot({ path: resolve(process.env.M0302_EVIDENCE_DIR, "barcode-review.png") });
    }
    await ownPage.keyboard.press("Escape");
    await button("Activate product").click();
    await ownPage.getByRole("alert").filter({ hasText: "Enter required attributes before activating a variant." }).waitFor();
    for (const [i,width] of ["24","18"].entries()) {
      await button("Edit variant").nth(i).click();
      await ownPage.getByText("Attributes and stock settings",{exact:true}).click();
      await ownPage.getByLabel(/Width \(cm\)/).fill(width);
      if (i===1) await field("One-piece stock").check();
      await button("Apply changes").click();
    }
    await button("Activate product").click();
    await ownPage.getByText("Active product saved.", { exact: true }).waitFor();
    for (const width of [1920, 768, 390, 320]) {
      await ownPage.setViewportSize({ width, height: 900 });
      if (width === 320) {
        const label = ownPage.locator('table[aria-label="Variants"] tbody span.ads-cell-label').filter({hasText:/^Barcode$/}).first();
        assert.equal(await label.evaluate(element => {
          const range = element.ownerDocument.createRange();
          range.selectNodeContents(element);
          return range.getClientRects().length;
        }),1,"Barcode label stays on one line");
      }
      assert.equal(await ownPage.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.window.innerWidth), true, "No overflow at " + width);
    }
    if (process.env.M0302_EVIDENCE_DIR) {
      await ownPage.screenshot({ path: resolve(process.env.M0302_EVIDENCE_DIR, "product-variants-320.png"), fullPage: true });
      await ownPage.setViewportSize({ width: 1920, height: 960 });
      await ownPage.screenshot({ path: resolve(process.env.M0302_EVIDENCE_DIR, "product-variants-1920.png"), fullPage: true });
    }
    await Promise.all([
      ownPage.waitForEvent("dialog").then(dialog => dialog.accept()),
      button("Archive product").click(),
    ]);
    await ownPage.getByText("Product archived.", { exact: true }).waitFor();
    assert.equal(await field("Product name").isDisabled(), true);
    const variants=ownPage.getByRole("table",{name:"Variants"});
    assert.equal(await variants.locator("tbody tr").count(),2);
    assert.ok(await button("Edit variant").first().isDisabled());
    await field("Find by product, variant or SKU").fill("bowl-small");
    await button("Search products").click();
    await button("Open Clay bowl").waitFor();

    assert.ok(await variants.getByText(generated,{exact:true}).count());
    const member = await fixture.session();
    await seedBrowserMember(fixture, owner.tenantId, member, "MEMBER");
    const denied = await open(member);
    await denied.getByRole("alert").filter({ hasText: /workspace access/ }).waitFor();
    assert.equal(await denied.getByText("Clay bowl").count(), 0);
    await caller(fixture.app, origin, member)("get", "products").expect(403);
    t.diagnostic("Owner lifecycle, validation recovery, staff denial and reflow at 1920, 768, 390 and 320 CSS pixels passed.");
  }));
