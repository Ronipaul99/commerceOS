import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "./browser-fixture.mjs";

const screens = JSON.parse(await readFile("apps/business-web/app/(owner-auth)/ui-review/screens.json", "utf8"));
const button = (p, name) => p.getByRole("button", { name, exact: true });
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

test("The screen library previews planned workflows without business API calls", { timeout: 210000 }, async t => {
  const flags = { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_UI_REVIEW: "1" };
  await withWorkspaceBrowser(t, { path: "/ui-review", flags }, async (fixture, open) => {
    const page = await open(await fixture.session());
    const requests = [], errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", req => { if (new URL(req.url()).pathname.startsWith("/api/")) requests.push(req.method()); });
    await page.reload();
    page.setDefaultTimeout(8000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const screen = async title => {
      await page.evaluate(hash => { globalThis.location.hash = hash; }, slug(title));
      await page.getByRole("heading", { name: title, level: 1, exact: true }).waitFor();
    };
    const size = width => page.setViewportSize({ width, height: 960 });
    const reflow = async name => {
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
        name + " overflow at " + page.viewportSize().width);
    };
    const capture = async name => {
      await reflow(name);
      if (!process.env.NAV_SCREENSHOTS) return;
      const dir = resolve(process.env.NAV_SCREENSHOTS, "planned");
      await mkdir(dir, { recursive: true });
      await page.screenshot({ path: resolve(dir, name + "-" + page.viewportSize().width + ".png"), fullPage: true });
    };
    await size(1440);
    await page.getByRole("heading", { name: "Dashboard" }).waitFor();
    await page.getByLabel("Report branch").selectOption("West");
    await page.getByText("Waiting for a current report.").waitFor();
    await page.getByLabel("Report branch").selectOption("");
    const search = page.getByRole("searchbox", { name: "Screen library" });
    await search.fill("M05.01");
    await page.getByRole("link", { name: "Orders", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search records" }).fill("missing");
    await button(page, "Clear filters").click();
    await button(page, "SO-1048").click();
    await page.getByRole("dialog", { name: "Sample record" }).waitFor();
    await page.keyboard.press("Escape");
    assert.ok(await button(page, "Create order").isDisabled());
    await page.getByRole("link", { name: "Preview New order" }).click();
    await page.getByLabel("Quantity").fill("4");
    await button(page, "Check draft").click();
    await page.getByText(/All sample fields filled/).waitFor();
    await screen("Point of sale");
    await button(page, "Clear").click();
    await page.getByText("Choose an item to start a cart.").waitFor();
    await page.getByRole("button", { name: /Clay bowl/ }).click();
    await button(page, "Remove one Clay bowl").waitFor();
    const select = page.getByRole("combobox", { name: "View", exact: true });
    for (const state of ["Loading", "Empty", "Unavailable", "Stale", "Denied"]) {
      await select.selectOption(state);
      await button(page, "Restore sample").click();
    }
    for (const width of [1440, 320]) {
      await size(width);
      for (const s of screens) {
        await screen(s.title);
        await reflow(s.title);
        if (width === 1440) await capture(slug(s.title));
      }
    }
    for (const width of [390, 430, 768, 1280, 1920]) {
      await size(width);
      await screen("Dashboard");
      await capture("dashboard");
    }
    await size(390);
    await button(page, "Browse screens").click();
    await button(page, "Finance").click();
    await page.getByRole("link", { name: "Settlements", exact: true }).click();
    await page.getByRole("heading", { name: "Settlements", level: 1 }).waitFor();
    await capture("settlements");
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    t.diagnostic(screens.length + " previews at 1440 and 320, responsive samples, local interactions and no API requests.");
  });
});
