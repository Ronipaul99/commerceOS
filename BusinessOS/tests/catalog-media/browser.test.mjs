import process from "node:process";
import { URL } from "node:url";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { merchant, product, variant } from "../catalog-products/fixture.mjs";
import { configuration, photo } from "./fixture.mjs";

const flags = {
  BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI: "1",
  BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI: "1", BUSINESSOS_CATALOG_MEDIA_FIXTURE_UI: "1",
};

test("M03.03 Owner finds a variant, retries an upload and orders private images", { timeout: 165_000 }, async t => {
  const config = configuration();
  await withWorkspaceBrowser(t, { path: "/workspaces/products", flags, ...config }, async (fixture, open) => {
    const start = await open(await fixture.session());
    const origin = new URL(start.url()).origin;
    const owner = await merchant(fixture, origin, "Tenant A");
    const body = product(owner.category.id, [variant("VASE-BLUE", { label: "Deep blue" })], { name: "Glass vase" });
    await owner.send("post", "products", { body }).expect(201);
    await owner.send("post", "products", { body: product(owner.category.id, [variant("CUP")]) }).expect(201);
    const page = await open(owner.session);
    page.setDefaultTimeout(12000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const button = name => page.getByRole("button", { name, exact: true });
    const label = name => page.getByLabel(name, { exact: true });
    await button("Open Sample product").waitFor();
    await label("Find by product, variant or SKU").fill("deep BLUE");
    await button("Search products").press("Enter");
    await button("Open Sample product").waitFor({ state: "detached" });
    await button("Open Glass vase").click();
    await button("Images").click();
    await page.getByText("No images yet.").waitFor();
    const choose = async (background, alt) => {
      await label("Choose image").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: await photo(background) });
      await label("Image description (alt text)").fill(alt);
      await button("Upload image").press("Enter");
    };
    config.mediaPolicy.scan = async () => "rejected";
    await choose("#1C4477", "Blue glass sample");
    await page.getByRole("alert").filter({ hasText: "safety scan" }).waitFor();
    assert.equal(await page.getByRole("img").count(), 0);
    config.mediaPolicy.scan = async () => "clean";
    await button("Upload image").press("Enter");
    await page.getByRole("img", { name: "Blue glass sample" }).waitFor();
    await choose("#85B1C6", "Pale glass sample");
    await page.getByRole("img", { name: "Pale glass sample" }).waitFor();
    await button("Move image 2 earlier").focus();
    assert.ok(await button("Move image 2 earlier").evaluate(el => el.matches(":focus-visible")));
    await button("Move image 2 earlier").press("Enter");
    assert.equal(await label("Alt text for image 1").inputValue(), "Pale glass sample");
    await label("Alt text for image 1").fill("Light blue glass");
    const dialog = page.waitForEvent("dialog").then(async prompt => {
      assert.match(prompt.message(), /unsaved image/);
      await prompt.dismiss();
    });
    await Promise.all([dialog, button("Close product").click()]);
    await button("Save images").press("Enter");
    await page.getByText("Images saved.", { exact: true }).waitFor();
    const prior = await page.getByRole("img").first().getAttribute("src");
    await button("Reload images").click();
    await page.getByText("Images saved.", { exact: true }).waitFor({ state: "detached" });
    await button("Reload images").waitFor();
    await page.waitForFunction(previous => {
      const images = [...globalThis.document.querySelectorAll('section[aria-label="Product images"] img')];
      return images.length === 2 && images[0].src !== previous &&
        images.every(el => el.complete && el.naturalWidth === 1280);
    }, prior);
    assert.equal(await label("Alt text for image 1").inputValue(), "Light blue glass");
    for (const width of [1920, 1440, 1280, 768, 430, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, "Reflow at " + width);
      if (process.env.M0303_EVIDENCE_DIR && [1440, 390].includes(width)) {
        await page.evaluate(() => globalThis.scrollTo({ top: 0, behavior: "instant" }));
        await page.screenshot({ path: resolve(process.env.M0303_EVIDENCE_DIR, "gallery-" + width + ".png"), fullPage: true });
      }
    }
    t.diagnostic("Verified variant search, rejected scan recovery, keyboard reorder, persisted alt text and gallery reflow.");
  });
});
