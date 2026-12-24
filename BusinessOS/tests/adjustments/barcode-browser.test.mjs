import assert from "node:assert/strict";
import { test } from "node:test";
import process from "node:process";
import { resolve } from "node:path";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { seed, setup } from "./fixture.mjs";

test("ADJ07-BC03-A/B exact selection, isolation, draft protection and no stock effects", { timeout: 230000 }, async t => {
  const config = setup();
  const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_INVENTORY_FIXTURE_UI: "1",
    BUSINESSOS_ADJUSTMENTS_FIXTURE_UI: "1" };
  await withWorkspaceBrowser(t, { path: "/workspaces/inventory/adjustments", flags, ...config }, async (fixture, open) => {
    const { db } = fixture;
    const start = await open(await fixture.session());
    const a = await seed(fixture, config, "Tenant A", new URL(start.url()).origin);
    const { rows: [product] } = await db.query(
      "UPDATE catalog_variants SET barcode=CASE WHEN id=$2 THEN '00017' ELSE '00018' END " +
      "WHERE tenant_id=$1 AND id IN ($2,$3) RETURNING product_id", [a.tenantId, a.id, a.second]);
    await a.send("put", "catalog/products/" + product.product_id + "/barcodes",
      { variantId: a.id, aliases: ["Alt+7"] }, 2).expect(200);
    await a.post({ quantity: "5" }).expect(201);
    await a.approve((await a.submit(await a.damage()).expect(201)).body.requestId);
    const large = { ...a.p, variantId: a.second };
    const annex = { ...large, ...a.otherBranch, branchLabel: "Annex" };
    config.positions.set(a.tenantId, [a.p, large, annex]);

    assert.equal((await a.positions().expect(200)).body.items.length, 3);
    const snapshot = async () => (await db.query(`SELECT
      (SELECT jsonb_agg(m ORDER BY m.id) FROM stock_movements m) AS movements,
      (SELECT jsonb_agg(b) FROM stock_balances b) AS balances,
      (SELECT jsonb_agg(a) FROM adjustments a) AS requests,
      (SELECT jsonb_agg(q) FROM quarantine_lots q) AS quarantine,
      (SELECT count(*) FROM adjustment_entries) AS entries,
      (SELECT count(*) FROM adjustment_commands) AS commands`)).rows[0];
    const before = await snapshot();
    assert.equal(before.commands, "2");
    assert.equal(before.quarantine.length, 1);
    const page = await open(a.session);
    page.setDefaultTimeout(12000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const writes = [], errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {
      if (r.url().includes("/api/v1/") && r.method() !== "GET") writes.push(r.method());
    });
    const field = page.getByLabel("Scan or enter barcode", { exact: true });
    const choice = page.getByRole("combobox", { name: "Item and location", exact: true });
    const result = page.getByRole("status", { name: "Adjustment barcode result" });
    const newAdjustment = page.getByRole("button", { name: "New adjustment", exact: true });
    const problem = text => page.getByRole("alert").filter({ hasText: text }).waitFor();
    const choose = async p => {
      const value = p.variantId + p.locationId;
      await choice.selectOption(value);
      await page.locator("select:enabled option:checked[value='" + value + "']").waitFor({ state: "attached" });
    };
    const scan = async code => {
      await field.fill(code);
      await field.press("Enter");
    };
    const small = result.getByText(/BOWL selected at Main .*Available 4 KG/);
    await choice.or(page.getByRole("alert").filter({ hasText: /\S/ })).first().waitFor();
    assert.equal(await page.getByRole("alert").first().textContent(), "");
    await choose(a.p);
    const manual = await page.locator("dl").first().innerText();
    await choose(large);
    await scan("00017");
    await small.waitFor();
    assert.equal(await choice.inputValue(), a.id + a.p.locationId);
    assert.equal(await page.locator("dl").first().innerText(), manual);
    await page.getByText(/1 of 1 KG remaining/).waitFor();
    assert.equal(await field.evaluate(el => el.matches(":focus") && el.selectionEnd === 5), true);
    for (const width of [1920, 1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 960 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
        "Reflow at " + width);
      if (process.env.M0307_EVIDENCE_DIR && [1440, 768, 390].includes(width)) {
        await page.evaluate(() => globalThis.scrollTo(0, 0));
        await page.screenshot({ path: resolve(process.env.M0307_EVIDENCE_DIR, "bc03-" + width + ".png"), fullPage: true });
      }
    }
    const refresh = page.waitForResponse("**/inventory/adjustment-positions*");
    await field.press("Enter");
    assert.equal((await refresh).status(), 200);
    await small.waitFor();
    await field.fill("alt+7");
    await page.getByRole("button", { name: "Find variant", exact: true }).click();
    await small.waitFor();
    await scan("unknown");
    await problem("No matching item");
    assert.equal(await choice.inputValue(), a.id + a.p.locationId);
    await choose(annex);
    assert.equal(await field.inputValue(), "");
    await page.getByText("Select an item at Annex / Primary. Stock stays unchanged.").waitFor();
    await scan("00017");
    await problem("No matching item");
    assert.equal(await choice.inputValue(), a.second + annex.locationId);
    assert.equal(await result.innerText(), "");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.getByText("No quarantine records.").waitFor();

    // A stale success must not move a manual selection to another site.
    await choose(large);
    const held = page.waitForRequest("**/inventory/adjustment-positions*");
    const resume = Promise.withResolvers();
    await page.route("**/inventory/adjustment-positions*", async route => {
      const response = await route.fetch();
      await resume.promise;
      await route.fulfill({ response });
    }, { times: 1 });
    await scan("00017");
    await held;
    assert.ok(await newAdjustment.isDisabled());
    await choose(annex);
    resume.resolve();
    await page.unrouteAll({ behavior: "wait" });
    assert.equal(await choice.inputValue(), a.second + annex.locationId);
    assert.equal(await result.innerText(), "");
    await choose(large);
    await page.route("**/inventory/adjustment-positions*", route => route.abort(), { times: 1 });
    await scan("00017");
    await problem("Could not check the item");
    assert.equal(await choice.inputValue(), a.second + a.p.locationId);
    await scan("00017");
    await small.waitFor();
    await page.context().setOffline(true);
    await page.getByText(/Offline[.]/).waitFor();
    assert.ok(await field.isDisabled());
    assert.equal(await result.innerText(), "");
    await page.context().setOffline(false);
    await field.click({ trial: true });

    await newAdjustment.click();
    assert.equal(await field.count(), 0);
    const quantity = page.getByLabel("Quantity (KG)");
    await quantity.fill("2");
    await page.getByLabel("Incident reference").fill("KEEP-1");
    await page.keyboard.press("Escape");
    await Promise.all([page.waitForEvent("dialog").then(d => d.dismiss()), scan("00018")]);
    await result.getByText(/Draft kept/).waitFor();
    await newAdjustment.click();
    assert.equal(await quantity.inputValue(), "2");
    assert.equal(await page.getByLabel("Incident reference").inputValue(), "KEEP-1");
    await page.keyboard.press("Escape");
    await Promise.all([page.waitForEvent("dialog").then(d => d.accept()), scan("00018")]);
    await result.getByText(/BOWL-L selected at Main/).waitFor();
    await newAdjustment.click();
    assert.equal(await page.getByLabel("Quantity (EA)").inputValue(), "");
    assert.equal(await page.getByLabel("Incident reference").inputValue(), "");
    await page.keyboard.press("Escape");
    config.positions.set(a.tenantId, [a.p]);
    await scan("00017");
    await problem("Access or workspace changed");
    assert.equal(await field.count(), 0);
    assert.equal(await choice.count(), 0);
    const manager = await open(a.manager);
    await manager.getByRole("heading", { name: "Posted", exact: true }).waitFor();
    assert.equal(await manager.getByRole("form", { name: "Barcode lookup" }).count(), 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(await snapshot(), before);
  });
});
