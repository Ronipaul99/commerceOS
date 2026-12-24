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
    await verifyExactLookup(page, owner);
    t.diagnostic("Verified variant search, rejected scan recovery, keyboard reorder, persisted alt text and gallery reflow.");
  });
});

async function verifyExactLookup(page, owner) {
  const draft = product(owner.category.id, [
    variant("BOWL-L", {label:"Large",barcode:"000240",attributes:{width:"25"}}),
    variant("BOWL-S", {label:"Small",barcode:"000241",attributes:{width:"15"}}),
  ],{name:"Ceramic bowl"});
  const created = (await owner.send("post","products",{body:draft}).expect(201)).body;
  const path = "products/"+created.id;
  const active = {...draft, status:"ACTIVE", variants:draft.variants.map(v=>({...v,status:"ACTIVE"}))};
  await owner.send("put",path,{body:active,match:1}).expect(200);
  await owner.send("put",path+"/barcodes",{body:{variantId:draft.variants[1].id,aliases:["Blue+17"]},match:2}).expect(200);
  const button = name => page.getByRole("button",{name,exact:true});
  const field = page.getByLabel("Scan or enter barcode",{exact:true});
  const match = page.getByRole("group",{name:/Barcode match/});
  const scan = async code => {
    await field.fill("");
    await field.pressSequentially(code);
    await field.press("Enter");
  };
  await page.setViewportSize({width:1440,height:960});
  await scan("blue+17");
  await match.getByText("Small",{exact:true}).waitFor();
  assert.equal(await match.count(),1);
  assert.equal(await match.evaluate(el=>el.ownerDocument.activeElement === el),true);
  const row = page.getByRole("row").filter({has:match});
  assert.match(await row.innerText(),/BOWL-S/);
  assert.match(await row.innerText(),/blue\+17/);
  assert.match(await row.innerText(),/Primary · 000241/);
  assert.match(await row.innerText(),/Alternate · Manufacturer/);
  assert.match(await row.innerText(),/Width · 15/);
  for (const width of [1440,768,390,320]) {
    await page.setViewportSize({width,height:960});
    assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),true);
    if (process.env.M0303_EVIDENCE_DIR && [1440,390].includes(width)) {
      await page.screenshot({path:resolve(process.env.M0303_EVIDENCE_DIR,"barcode-"+width+".png"),fullPage:true});
    }
  }
  await field.fill("240");
  await button("Find variant").click();
  await page.getByRole("alert").filter({hasText:"No active variant"}).waitFor();
  assert.equal(await match.count(),0);
  await field.fill("0".repeat(49));
  await field.press("Enter");
  await page.getByRole("alert").filter({hasText:"48 characters"}).waitFor();
  await field.fill("000240");
  await button("Find variant").click();
  await match.getByText("Large",{exact:true}).waitFor();

  // A result arriving after the operator starts a second scan cannot replace the newer selection.
  const delayed = "**/lookup/barcode?code=000241";
  let release;
  const gate = new Promise(resolveGate => { release = resolveGate; });
  await page.route(delayed, async route => {
    const response = await route.fetch();
    await gate;
    await route.fulfill({response});
  }, {times:1});
  const sent = page.waitForRequest(delayed);
  await scan("000241");
  await sent;
  await scan("000240");
  await match.getByText("Large",{exact:true}).waitFor();
  release();
  await page.unrouteAll({behavior:"wait"});
  assert.match(await match.innerText(), /Large/);
  await button("Details").click();
  const name = page.getByLabel("Product name",{exact:true});
  await name.fill("Keep this draft");
  const cancel = page.waitForEvent("dialog").then(dialog=>dialog.dismiss());
  await scan("000241");
  await cancel;
  assert.equal(await name.inputValue(),"Keep this draft");
  assert.equal(await match.count(),0);
  assert.equal((await owner.send("get",path).expect(200)).body.version,3);
}
