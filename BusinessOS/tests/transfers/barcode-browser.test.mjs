import assert from "node:assert/strict";
import { resolve } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { setup } from "./fixture.mjs";
import { labelledTransfer } from "./barcode-fixture.mjs";

test("TR09-BC03-A verify a pick and partial delivery without editing quantities", { timeout: 240000 }, async t => {
  const config = setup();
  const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_INVENTORY_FIXTURE_UI: "1", BUSINESSOS_TRANSFERS_FIXTURE_UI: "1" };
  await withWorkspaceBrowser(t, { path: "/workspaces/inventory/transfers", flags, ...config }, async (f, open) => {
    const start = await open(await f.session());
    const a = await labelledTransfer(f, config, new URL(start.url()).origin);
    const id = await a.prepare("5", "approve");
    const line = (await a.detail(id).expect(200)).body.lines[0];
    const writes = [], errors = [];
    const button = (page, name) => page.getByRole("button", { name, exact: true });
    const field = page => page.getByLabel("Scan or enter barcode", { exact: true });
    const desk = async session => {
      const page = await open(session);
      page.setDefaultTimeout(16000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      page.on("pageerror", e => errors.push(e.message));
      page.on("request", r => {
        if (r.url().includes("/api/v1/catalog/")) errors.push("unexpected catalog request");
        if (r.url().includes("/stock-transfers/") && r.method() !== "GET") writes.push(r.url().split("/").pop());
      });
      await button(page, "Open transfer").click();
      await field(page).waitFor();
      return page;
    };
    const scan = async (page, code) => {
      await field(page).fill(code);
      await field(page).press("Enter");
    };
    const confirm = async (page, name) => {
      await Promise.all([page.waitForEvent("dialog").then(d => d.accept()), button(page, name).click()]);
    };
    const capture = async (page, role) => {
      const contrast = await page.getByRole("region", { name: "Verify transfer" }).evaluate(panel => {
        const luminance = value => value.match(/\d+/g).slice(0, 3).reduce((sum, n, i) => {
          const c = Number(n) / 255;
          return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        }, 0);
        const bg = luminance(globalThis.getComputedStyle(panel).backgroundColor);
        return Math.min(...Array.from(panel.querySelectorAll("strong, label, button, small"), el =>
          (bg + 0.05) / (luminance(globalThis.getComputedStyle(el).color) + 0.05)));
      });
      t.diagnostic(role + " minimum panel text contrast " + contrast.toFixed(2));
      assert.ok(contrast >= 4.5);
      for (const width of [320, 390, 768, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => globalThis.scrollTo({ top: 0, behavior: "instant" }));
        assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), role + " " + width);
        if (process.env.M0309_EVIDENCE_DIR && [390, 768, 1440].includes(width))
          await page.screenshot({ path: resolve(process.env.M0309_EVIDENCE_DIR, "bc03-" + role + "-" + width + ".png"), fullPage: true });
      }
    };
    const picker = await desk(a.picker.session);
    await picker.getByText("Pick at Branch A").waitFor();
    const started = Date.now();
    await scan(picker, "00017");
    await picker.getByText("BOWL · 5 KG to pick").waitFor();
    t.diagnostic("Source input to visible match " + (Date.now() - started) + " ms");
    assert.ok(await field(picker).evaluate(el => el.matches(":focus")));
    await capture(picker, "pick");
    await button(picker, "Go to line").press("Enter");
    assert.ok(await picker.locator("#pick-" + line.lineId).evaluate(el => el.matches(":focus")));
    const gate = Promise.withResolvers();
    const url = "**/stock-transfers/*/lookup/barcode?*";
    await picker.route(url, async route => {
      await gate.promise;
      await route.continue();
    }, { times: 1 });
    const first = picker.waitForRequest(url);
    await scan(picker, "00017");
    await first;
    await scan(picker, "00018");
    gate.resolve();
    await picker.getByText(/No open line matches/).waitFor();
    assert.equal(await button(picker, "Go to line").count(), 0);
    await scan(picker, "Alt+7");
    await picker.getByText("BOWL · 5 KG to pick").waitFor();
    assert.deepEqual(writes, []);
    await confirm(picker, "Confirm pick");
    await button(picker, "Dispatch stock").waitFor();
    assert.equal(await field(picker).count(), 0);
    await confirm(picker, "Dispatch stock");
    await picker.getByRole("heading", { name: "In transit", exact: true }).waitFor();
    const receiver = await desk(a.receiver.session);
    await receiver.getByText("Receive at Branch B").waitFor();
    const ref = receiver.getByLabel("Delivery reference");
    const accepted = receiver.getByLabel("Accepted BOWL");
    const damaged = receiver.getByLabel("Damaged BOWL");
    await ref.fill("SPLIT-1");
    await accepted.fill("2.75");
    await damaged.fill("0.25");
    for (const label of ["00017", "Alt+7"]) {
      await scan(receiver, label);
      await receiver.getByText("BOWL · 5 KG outstanding").waitFor();
    }
    assert.equal(await ref.inputValue(), "SPLIT-1");
    assert.equal(await accepted.inputValue(), "2.75");
    assert.equal(await damaged.inputValue(), "0.25");
    await button(receiver, "Go to accepted quantity").press("Enter");
    assert.ok(await accepted.evaluate(el => el.matches(":focus")));
    assert.deepEqual(writes, ["pick", "dispatch"]);
    await accepted.fill("3");
    await damaged.fill("0");
    await confirm(receiver, "Record receipt");
    await receiver.getByText(/Version 5/).waitFor();
    await scan(receiver, "00017");
    await receiver.getByText("BOWL · 2 KG outstanding", { exact: true }).waitFor();
    await capture(receiver, "receipt");
    await a.act(id, "receive", { deliveryRef: "SPLIT-2", reason: "PARTIAL_DELIVERY",
      lines: [{ lineId: line.lineId, accepted: "1", damaged: "0" }] });
    await scan(receiver, "00017");
    await receiver.getByText(/The transfer or stock changed/).waitFor();
    assert.ok(await button(receiver, "Record receipt").isDisabled());
    await button(receiver, "Refresh transfers").click();
    await receiver.getByText(/Version 6/).waitFor();
    await scan(receiver, "00017");
    await receiver.getByText("BOWL · 1 KG outstanding", { exact: true }).waitFor();
    await receiver.context().setOffline(true);
    await receiver.getByText(/Offline[.]/).waitFor();
    assert.ok(await field(receiver).isDisabled());
    await receiver.context().setOffline(false);
    await button(receiver, "Record receipt").click({ trial: true });
    a.route.grants[a.receiver.id] = [];
    await scan(receiver, "00017");
    await receiver.getByText(/Access changed/).waitFor();
    assert.equal(await field(receiver).count(), 0);
    assert.equal(await accepted.count(), 0);
    assert.deepEqual(writes, ["pick", "dispatch", "receive"]);
    assert.deepEqual(errors, []);
  });
});
