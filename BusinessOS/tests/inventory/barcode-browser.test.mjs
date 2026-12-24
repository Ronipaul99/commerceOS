import assert from "node:assert/strict";
import { test } from "node:test";
import process from "node:process";
import { resolve } from "node:path";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { seed, setup } from "./fixture.mjs";

test("INV05 BC-03 exact stock lookup is location-bound and never posts", { timeout: 210000 }, async t => {
  const config = setup();
  const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_INVENTORY_FIXTURE_UI: "1" };
  await withWorkspaceBrowser(t, { path: "/workspaces/inventory", flags, ...config }, async (fixture, open) => {
    const { db } = fixture;
    const start = await open(await fixture.session());
    const a = await seed(fixture, config, "Tenant A", new URL(start.url()).origin);
    const { rows: [product] } = await db.query(
      "UPDATE catalog_variants SET barcode='00017' WHERE tenant_id=$1 AND id=$2 RETURNING product_id",
      [a.tenantId, a.id]);
    await a.send("put", "catalog/products/" + product.product_id + "/barcodes",
      { variantId: a.id, aliases: ["Alt+7"] }, 2).expect(200);
    await a.post().expect(201);
    const snapshot = async () => (await db.query(`SELECT
      (SELECT jsonb_agg(m) FROM stock_movements m) AS movements,
      (SELECT jsonb_agg(b) FROM stock_balances b) AS balances,
      (SELECT count(*) FROM outbox_events WHERE event_type='inventory.movement_posted') AS events`)).rows[0];
    const before = await snapshot();
    assert.equal(before.movements.length, 1);
    assert.equal(before.balances.length, 1);

    const page = await open(a.session);
    page.setDefaultTimeout(12000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const writes = [], errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (request.url().includes("/api/v1/") && request.method() !== "GET") writes.push(request.method());
    });
    const field = page.getByLabel("Scan or enter barcode", { exact: true });
    const result = page.getByRole("status", { name: "Barcode stock result" });
    const branch = page.getByRole("combobox", { name: "Branch", exact: true });
    const scan = async code => {
      await field.fill(code);
      await field.press("Enter");
    };
    const available = result.getByText("Available 1.25 KG", { exact: true });
    await scan("00017");
    await available.waitFor();
    assert.ok(await available.evaluate(el => el.getBoundingClientRect().bottom <= globalThis.innerHeight),
      "Mobile scan reveals the available quantity without losing focus");
    assert.match(await result.innerText(), /Clay bowl · Small · BOWL/);
    assert.match(await result.innerText(), /Tenant A MAIN \/ Primary/);
    assert.match(await result.innerText(), /Reserved 0 KG/);
    assert.equal(await field.evaluate(el => el === el.ownerDocument.activeElement && el.selectionEnd === 5), true);
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
        "Reflow at " + width);
      if (process.env.M0305_EVIDENCE_DIR && width !== 320) {
        await page.screenshot({ path: resolve(process.env.M0305_EVIDENCE_DIR, "bc03-" + width + ".png"), fullPage: true });
      }
    }
    const reread = page.waitForResponse(response => response.url().includes("variantId=" + a.id));
    await field.press("Enter");
    assert.equal((await reread).status(), 200);
    await available.waitFor();
    await field.fill("alt+7");
    assert.equal(await result.innerText(), "");
    await page.getByRole("button", { name: "Find variant" }).click();
    await available.waitFor();
    await scan("unknown");
    await page.getByRole("alert").filter({ hasText: "No active match" }).waitFor();
    assert.equal(await result.innerText(), "");
    assert.equal(await page.getByRole("dialog").count(), 0);

    const exact = "**/inventory/balances?*variantId=*";
    await page.route(exact, route => route.abort(), { times: 1 });
    await scan("00017");
    await page.getByRole("alert").filter({ hasText: "Could not check stock" }).waitFor();
    assert.equal(await result.innerText(), "");

    // Hold the old site's response until the new site is loaded.
    const held = Promise.withResolvers();
    const resume = Promise.withResolvers();
    await page.route(exact, async route => {
      const response = await route.fetch();
      held.resolve();
      await resume.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    await scan("00017");
    await held.promise;
    await branch.selectOption(a.positions[1].branchId);
    await page.getByText("No stock recorded here.", { exact: true }).waitFor();
    resume.resolve();
    await page.unrouteAll({ behavior: "wait" });
    assert.equal(await result.innerText(), "");
    await scan("00017");
    await result.getByText("Available 0 KG", { exact: true }).waitFor();
    assert.match(await result.innerText(), /Tenant A ANNEX/);
    assert.match(await result.innerText(), /No movements recorded/);
    assert.deepEqual(await snapshot(), before);

    // Exercise the UI guard even if a response arrives with a different location.
    await page.route(exact, async route => {
      const response = await route.fetch();
      const json = await response.json();
      json.items[0].locationId = a.positions[0].locationId;
      await route.fulfill({ response, json });
    }, { times: 1 });
    await scan("00017");
    await page.getByRole("alert").filter({ hasText: "No active match" }).waitFor();
    assert.equal(await result.innerText(), "");

    const unit = config.units.get(a.tenantId + a.id);
    config.units.delete(a.tenantId + a.id);
    await scan("00017");
    await page.getByRole("alert").filter({ hasText: "Check the stock unit" }).waitFor();
    config.units.set(a.tenantId + a.id, { unit: "EA", scale: 0 });
    await scan("00017");
    await result.getByText(/Needs review/).waitFor();
    assert.doesNotMatch(await result.innerText(), /Available/);
    config.units.set(a.tenantId + a.id, unit);

    // A valid catalog match with an unavailable inventory grant must reveal no result.
    config.allowed.delete(a.tenantId);
    await scan("00017");
    await page.getByRole("alert").filter({ hasText: "Inventory access changed" }).waitFor();
    assert.equal(await result.count(), 0);
    assert.equal(await field.count(), 0);
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  });
});
