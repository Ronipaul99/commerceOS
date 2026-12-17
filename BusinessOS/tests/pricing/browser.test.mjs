import assert from "node:assert/strict";
import { test } from "node:test";
import process from "node:process";
import { resolve } from "node:path";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { price, seed, setup } from "./fixture.mjs";

const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI: "1",
  BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI: "1", BUSINESSOS_PRICING_FIXTURE_UI: "1" };

test("M03.04 Owner pricing, conflict recovery, discount and override", { timeout: 185_000 }, async t => {
  const config = setup();
  await withWorkspaceBrowser(t, { path: "/workspaces/products", flags, ...config }, async (fixture, open) => {
    const start = await open(await fixture.session());
    const a = await seed(fixture, config, "Tenant A", new URL(start.url()).origin);
    const page = await open(a.session);
    page.setDefaultTimeout(12000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const button = name => page.getByRole("button", { name, exact: true });
    const field = name => page.getByLabel(name, { exact: true });
    const text = name => page.getByText(name, { exact: true });
    const confirm = async name => Promise.all([page.waitForEvent("dialog").then(dialog => dialog.accept()), button(name).click()]);
    await button("Open Clay bowl").click();
    await button("Pricing").click();
    await text("No price set for this scope.").waitFor();
    const amount = field("Selling price (USD)");
    await amount.fill("5.011");
    await field("Reason for change").fill("New price");
    await button("Save price").press("Enter");
    await page.getByRole("alert").filter({ hasText: "decimal places" }).waitFor();
    assert.ok(await page.getByRole("alert").filter({ hasText: "decimal places" }).evaluate(el => el === globalThis.document.activeElement));
    await amount.fill("5.01");
    await page.getByRole("combobox", { name: "Tax display" }).selectOption("EXCLUSIVE");
    await confirm("Save price");
    await text("Price saved.").waitFor();
    await text("Preview a sale").click();
    await field("Quantity").fill("2");
    await text("Manual discount").click();
    await field("Discount value").fill("0.02");
    await button("Preview price").click();
    await text("USD 10.02").waitFor();
    await text("USD 10.00").waitFor();
    await field("Discount value").fill("");
    await button("Preview price").click();
    await text("Override unit price").click();
    await field("Replacement price").fill("4.50");
    await field("Override reason").fill("Authorized adjustment");
    await confirm("Confirm override");
    await text("USD 9.02").waitFor();
    await text("Manual discount").click();
    await text("Price history").click();
    await text("Changed by you").waitFor();
    assert.ok(!(await page.getByRole("region", { name: "Variant pricing" }).innerText()).includes("\u00c2"));
    for (const width of [1920,1440,1280,768,430,390,320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Reflow " + width);
      if (process.env.M0304_EVIDENCE_DIR && [1440,390].includes(width)) {
        await page.evaluate(() => globalThis.scrollTo({ top: 0, behavior: "instant" }));
        await page.screenshot({ path: resolve(process.env.M0304_EVIDENCE_DIR, "pricing-" + width + ".png"), fullPage: true });
      }
    }
    const current = (await a.send("get", a.path)).body.windows[0];
    await a.send("put", a.path, { ...price, saleMinor: "800", replacePriceId: current.priceId }, 2).expect(200);
    await amount.fill("7.00");
    await field("Reason for change").fill("Later price");
    await confirm("Save price");
    await page.getByRole("alert").filter({ hasText: "Pricing changed" }).waitFor();
    assert.equal(await amount.inputValue(), "7.00");
    await confirm("Reload prices");
    await page.getByText(/Current price USD 8.00/).waitFor();
    t.diagnostic("Owner price creation, two previews, approved override, history, conflict recovery and seven viewport widths.");
  });
});
