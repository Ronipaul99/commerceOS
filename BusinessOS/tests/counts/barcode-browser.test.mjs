import assert from "node:assert/strict";
import { resolve } from "node:path";
import { URL } from "node:url";
import { test } from "node:test";
import process from "node:process";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { setup } from "./fixture.mjs";
import { barcodeCount } from "./barcode-fixture.mjs";

test("CNT08-BC03 blind lookup, rapid unit scans, retry and manual correction", { timeout: 250000 }, async t => {
  const config = setup();
  const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_INVENTORY_FIXTURE_UI: "1",
    BUSINESSOS_COUNTS_FIXTURE_UI: "1" };
  await withWorkspaceBrowser(t, { path: "/workspaces/inventory/counts", flags, ...config }, async (fixture, open) => {
    const start = await open(await fixture.session());
    const { a, id, line } = await barcodeCount(fixture, config, new URL(start.url()).origin, { measured: true });
    const page = await open(a.first);
    page.setDefaultTimeout(16000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const writes = [], errors = [], forbidden = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {
      if (r.url().includes("/api/v1/catalog/")) forbidden.push(r.url());
      if (r.url().includes("/inventory/counts/") && r.method() !== "GET")
        writes.push({ method: r.method(), key: r.headers()["idempotency-key"], body: r.postDataJSON() });
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const field = page.getByLabel("Scan or enter barcode", { exact: true });
    const sku = page.getByLabel("BOWL (EA)", { exact: true });
    const result = page.getByRole("status", { name: "Scan result" });
    const scan = async value => {
      await field.fill(value);
      await field.press("Enter");
    };
    await button("Open count").click();
    await field.waitFor();
    assert.equal(await button("Find item").getAttribute("aria-pressed"), "true");
    await scan("00017");
    await result.getByText(/BOWL · Uncounted/).waitFor();
    await button("Go to quantity").click();
    assert.ok(await sku.evaluate(el => el.matches(":focus")));
    await scan("UNKNOWN");
    await page.getByRole("alert").filter({ hasText: "No matching item" }).waitFor();
    assert.equal(await sku.inputValue(), "");
    assert.equal(writes.length, 0);
    await button("Count units").click();
    await scan("00018");
    await page.getByRole("alert").filter({ hasText: "manual quantity" }).waitFor();
    assert.equal(writes.length, 0);

    await button("Count units").click();
    const lookup = "**/inventory/counts/*/lookup/barcode?*";
    const gate = Promise.withResolvers();
    await page.route(lookup, async route => {
      await gate.promise;
      await route.continue();
    }, { times: 1 });
    const first = page.waitForRequest(lookup);
    await scan("00017");
    await first;
    await scan("Alt+7");
    gate.resolve();
    await result.getByText("BOWL · Saved 2 EA", { exact: true }).waitFor();
    assert.equal(await sku.inputValue(), "2");
    assert.equal(writes.length, 2);
    assert.ok(writes[0].key && writes[0].key !== writes[1].key);
    assert.deepEqual(writes.map(r => r.body.quantity), ["1","2"]);
    assert.ok(await field.evaluate(el => el.matches(":focus")));
    assert.doesNotMatch(await page.locator("main").innerText(), /Expected|On hand|Variance|17 EA/i);
    for (const width of [1920,1440,768,390,320]) {
      await page.setViewportSize({ width, height: 960 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
        "Reflow " + width);
      if (process.env.M0308_EVIDENCE_DIR && [1440,768,390].includes(width)) {
        await page.evaluate(() => globalThis.scrollTo(0, 0));
        await page.screenshot({ path: resolve(process.env.M0308_EVIDENCE_DIR, "bc03-" + width + ".png"), fullPage: true });
      }
    }

    await page.route("**/inventory/counts/*/lines/*", async route => {
      await route.fetch();
      await route.abort();
    }, { times: 1 });
    await scan("00017");
    await button("Retry same request").click();
    await page.locator("input[id='" + line.id + "']:enabled").waitFor();
    assert.equal(await sku.inputValue(), "3");
    assert.equal(writes.length, 4);
    assert.deepEqual(writes[2], writes[3]);
    assert.equal((await a.detail(id)).body.version, 4);

    await sku.fill("1");
    assert.ok(await button("Count units").isDisabled());
    await button("Save BOWL").click();
    await sku.click({ trial: true });
    assert.equal((await a.detail(id)).body.lines.find(l => l.id === line.id).quantity, "1");
    await page.reload();
    await button("Open count").click();
    await sku.waitFor();
    assert.equal(await sku.inputValue(), "1");
    assert.equal(await button("Find item").getAttribute("aria-pressed"), "true");
    await a.save(id, line.id, { expectedVersion: 5, quantity: "4" }).expect(200);
    await button("Count units").click();
    await scan("00017");
    await page.getByRole("alert").filter({ hasText: "count changed" }).waitFor();
    await sku.click({ trial: true });
    assert.equal(await sku.inputValue(), "4");
    assert.equal(writes.length, 5);
    assert.ok(writes.every(w => w.method === "PUT"));
    assert.deepEqual(errors, []);
    assert.deepEqual(forbidden, []);
    assert.equal((await a.read()).body.items[0].onHand, "17");
  });
});
