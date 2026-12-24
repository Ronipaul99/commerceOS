import assert from "node:assert/strict";
import process from "node:process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { catalogPolicy, catalogTenant } from "./acceptance.mjs";
import { withEmbeddedCatalog } from "./embedded-fixture.mjs";

const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI: "1" };
const add = page => page.getByRole("button", { name: "Add category", exact: true });
const save = page => page.getByRole("button", { name: "Save catalog changes" });
const advanced = page => page.getByText("Attributes, translations and presets", { exact: true });

test("CAT05 Chromium Owner editing, copying presets, export and access", { timeout: 90_000 }, t =>
  withWorkspaceBrowser(t, { path: "/workspaces/catalog", flags, catalogPolicy, fixtureFactory: withEmbeddedCatalog }, async (fixture, open) => {
    t.diagnostic("HTTPS proxy and embedded test API started.");
    const owner = await catalogTenant(fixture, "Ceramics studio");
    const other = await catalogTenant(fixture, "Stationery studio", { elevated: false });
    const staff = await catalogTenant(fixture, "Fixture staff", { kind: "MEMBER" });
    const page = await open(owner.session);
    page.setDefaultTimeout(8_000);
    t.diagnostic("Chromium opened the Owner route.");
    await page.getByText("No categories yet.", { exact: false }).waitFor();
    await add(page).focus();
    await page.keyboard.press("Enter");
    const heading = page.getByRole("heading", { name: "New category" });
    await heading.waitFor();
    assert.equal(await heading.evaluate(element => element === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await page.getByLabel("Category name", { exact: true }).evaluate(element => element === document.activeElement), true);
    await page.getByLabel("Category name", { exact: true }).fill("Ceramics");
    await page.getByLabel("Category code", { exact: true }).fill("ceramics");
    await save(page).click();
    await page.getByText("Catalog changes saved.").waitFor();
    await add(page).click();
    await page.getByLabel("Category name", { exact: true }).fill("Bowls");
    await page.getByLabel("Category code", { exact: true }).fill("bowls");
    await page.getByLabel("Parent category", { exact: true }).selectOption({ label: "Ceramics" });
    await advanced(page).click();
    await page.getByRole("button", { name: "Add category translation" }).click();
    await page.getByLabel("Language tag 1").fill("fr");
    await page.getByLabel("Translated label 1").fill("Bols");
    await page.getByRole("button", { name: "Add attribute", exact: true }).click();
    await page.getByLabel("Attribute label").fill("Diameter");
    await page.getByLabel("Attribute code").fill("diameter");
    await page.getByLabel("Value type").selectOption("DECIMAL");
    await page.getByLabel("Unit (optional)").fill("cm");
    await page.getByLabel("Required for this category").check();
    await page.getByLabel("New preset name").fill("Ceramic dimensions");
    await page.getByRole("button", { name: "Save attributes as preset" }).click();
    await save(page).click();
    await page.getByText("Ceramics / Bowls", { exact: true }).waitFor();
    assert.equal(await page.getByText("Catalog changes saved.").isVisible(), true);
    t.diagnostic("Nested categories, translations, attributes and preset published.");

    const categoryName = page.getByLabel("Category name", { exact: true });
    await categoryName.fill("Unsaved bowls");
    for (const next of [
      add(page),
      page.getByRole("button", { name: "Edit Ceramics", exact: true }),
      page.getByRole("button", { name: "Cancel edit", exact: true }),
      page.getByRole("link", { name: "Back to workspaces" }),
    ]) {
      await Promise.all([
        page.waitForEvent("dialog").then(async dialog => {
          await dialog.dismiss();
          assert.match(dialog.message(), /unsaved/i);
        }),
        next.click(),
      ]);
      assert.equal(await categoryName.inputValue(), "Unsaved bowls");
    }
    await Promise.all([
      page.waitForEvent("dialog").then(dialog => dialog.accept()),
      page.getByRole("button", { name: "Edit Ceramics", exact: true }).click(),
    ]);
    assert.equal(await categoryName.inputValue(), "Ceramics");
    await page.getByRole("button", { name: "Edit Bowls", exact: true }).click();
    assert.equal(await categoryName.inputValue(), "Bowls");

    await add(page).click();
    await page.getByLabel("Category name", { exact: true }).fill("Vases");
    await page.getByLabel("Category code", { exact: true }).fill("bowls");
    const details = page.locator("details").filter({ has: advanced(page) }).first();
    if (!await details.evaluate(element => element.open)) await advanced(page).click();
    await page.getByLabel("Existing preset").selectOption({ label: "Ceramic dimensions" });
    await page.getByRole("button", { name: "Add preset attributes" }).click();
    assert.equal(await page.getByLabel("Attribute code").inputValue(), "diameter");
    await save(page).click();
    await page.getByRole("alert").filter({ hasText: "Use each category code once." }).waitFor();
    await page.getByLabel("Category code", { exact: true }).fill("vases");
    await save(page).click();
    await page.getByRole("button", { name: "Edit Vases" }).waitFor();

    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export taxonomy" }).click();
    const file = await downloading;
    assert.equal(file.suggestedFilename(), "catalog-taxonomy.json");
    const published = JSON.parse(await readFile(await file.path(), "utf8"));
    assert.equal(published.revision, 4);
    assert.equal(published.categories.find(row => row.slug === "bowls").attributes[0].unit, "cm");
    assert.equal(published.categories.find(row => row.slug === "vases").attributes[0].required, true);
    assert.equal(published.presets[0].label, "Ceramic dimensions");

    await page.getByRole("button", { name: "Edit Bowls" }).click();
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "No horizontal overflow at " + width);
    }
    const artifacts = process.env.M0301_EVIDENCE_DIR;
    if (artifacts) {
      if (await details.evaluate(element => element.open)) await advanced(page).click();
      await page.screenshot({ path: resolve(artifacts, "catalog-mobile.png"), fullPage: true, animations: "disabled" });
      await page.setViewportSize({ width: 1440, height: 960 });
      await advanced(page).click();
      await page.screenshot({ path: resolve(artifacts, "catalog-desktop.png"), fullPage: true, animations: "disabled" });
    }

    const secondPage = await open(other.session);
    secondPage.setDefaultTimeout(8_000);
    await secondPage.getByText("Read-only access.", { exact: false }).waitFor();
    assert.equal(await add(secondPage).count(), 0);
    assert.equal(await secondPage.getByText("Bowls", { exact: false }).count(), 0);
    const staffPage = await open(staff.session);
    staffPage.setDefaultTimeout(8_000);
    await staffPage.getByRole("alert").filter({ hasText: "Your current access" }).waitFor();
    assert.equal(await staffPage.getByRole("button", { name: "Export taxonomy" }).count(), 0);
    t.diagnostic("Keyboard focus and responsive reflow checked at 1440, 768, 390 and 320 CSS pixels.");
  }));
