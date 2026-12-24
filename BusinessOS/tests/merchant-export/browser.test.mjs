import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { MerchantPrivacy } from "../../apps/api/dist/merchant-export/privacy.js";
import { MerchantReports } from "../../apps/api/dist/merchant-export/reports.js";
import { tenant } from "../audit-history/fixtures.mjs";
import { client } from "../import-commit/fixtures.mjs";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { merchantFixture, withMerchantWorker } from "./fixtures.mjs";

function ratio({ color, background }) {
  const luminance = rgb => rgb.map(channel => channel / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const ordered = [luminance(color), luminance(background)].sort((a, b) => b - a);
  return (ordered[0] + 0.05) / (ordered[1] + 0.05);
}

function readColors(node) {
  const css = globalThis.getComputedStyle(node);
  const canvas = globalThis.document.createElement("canvas").getContext("2d");
  const rgb = value => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = value;
    canvas.fillRect(0, 0, 1, 1);
    return Array.from(canvas.getImageData(0, 0, 1, 1).data).slice(0, 3);
  };
  return { color: rgb(css.color), background: rgb(css.backgroundColor) };
}

test("M0211-06: export download, retention hold, cancel, access and responsive keyboard flow", { timeout: 190_000 }, async t => {
  const fixture = merchantFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces/data-and-privacy", flags: { BUSINESSOS_STAGE_GOOGLE_AUTH: "0",
    BUSINESSOS_MERCHANT_EXPORT_FIXTURE_UI: "1" }, ...fixture.options }, async (context, open) => {
    const a = await tenant(context, fixture, "Tenant A", "https://workspace.example.test");
    const page = await open(a.actor), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    a.send = client(context.app, a.actor, new URL(page.url()).origin);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByText("No exports requested yet.").waitFor();
    await page.getByText("No privacy requests opened yet.").waitFor();
    await page.getByLabel("Export the selected workspace data.").press("Space");
    const requestExport = page.getByRole("button", { name: "Request export" });
    await page.waitForFunction(() => !globalThis.document.querySelector('section[aria-labelledby="create-export"] form button[type=submit]').disabled);
    const buttonRatio = ratio(await requestExport.evaluate(readColors));
    assert.ok(buttonRatio >= 4.5, "primary action contrast " + buttonRatio);
    await requestExport.press("Enter");
    await page.getByText("Export requested.", { exact: true }).waitFor();
    await page.getByText("Queued", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Cancel export", exact: true }).press("Enter");
    await page.getByRole("button", { name: "Confirm cancellation" }).press("Enter");
    await page.getByText("Cancelled", { exact: true }).waitFor();
    await page.getByLabel("Export the selected workspace data.").press("Space");
    await page.getByRole("button", { name: "Request export" }).press("Enter");
    await page.getByText("Queued", { exact: true }).waitFor();
    await withMerchantWorker(context.app, async () => {
      const action = page.getByRole("button", { name: "Download CSV" });
      await action.waitFor();
      const pending = page.waitForEvent("download");
      await action.press("Enter");
      const file = await pending;
      assert.equal(file.suggestedFilename(), "businessos-export.csv");
      assert.match(await readFile(await file.path(), "utf8"), /^"schemaVersion","snapshotAt","id","sku",/);
      await page.getByText("Export downloaded.", { exact: true }).waitFor();
      await page.waitForFunction(() => globalThis.document.activeElement?.textContent === "Export downloaded.");
      const job = (await a.send("get", "exports").expect(200)).body.items.find(row => row.status === "READY");
      await context.db.query("UPDATE report_jobs SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [job.id]);
      await page.getByRole("button", { name: "Refresh status" }).press("Enter");
      await page.getByText("Expired", { exact: true }).waitFor();
    });
    await page.getByLabel("Export the selected workspace data.").press("Space");
    await requestExport.press("Enter");
    await page.getByText("Queued", { exact: true }).waitFor();
    const failed = (await a.send("get", "exports").expect(200)).body.items.find(row => row.status === "QUEUED");
    await context.db.query("UPDATE report_jobs SET status='RUNNING',attempts=3,lease_until=clock_timestamp()-interval '1 second'"
      + " WHERE id=$1", [failed.id]);
    await context.app.get(MerchantReports).expire();
    await page.getByText("The export could not be prepared. Request a new export to retry.", { exact: true }).waitFor();
    await page.getByLabel("Open this request for review.").press("Space");
    await page.getByRole("button", { name: "Submit request" }).press("Enter");
    await page.getByText("Awaiting verification", { exact: true }).waitFor();
    const { items: [record] } = (await a.send("get", "privacy-requests").expect(200)).body;
    const who = randomUUID();
    fixture.reviews.set([who, a.tenant, record.id].join(":"), { tenant: a.tenant, customerId: null, expiresAt: new Date(Date.now()+60_000),
      subjectVerified: true, holdActive: true, policyRevision: 1 });
    await context.app.get(MerchantPrivacy).assess(who, a.tenant, record.id, '"1"', randomUUID());
    await page.getByRole("button", { name: "Refresh status" }).press("Enter");
    await page.getByText("Retention hold", { exact: true }).waitFor();
    await page.getByText("An active hold preserves the affected data.").waitFor();
    const holdRatio = ratio(await page.getByText("Retention hold", { exact: true }).evaluate(readColors));
    assert.ok(holdRatio >= 4.5, "retention hold badge contrast " + holdRatio);
    t.diagnostic("Rendered contrast " + buttonRatio.toFixed(2) + ":1 primary button, " + holdRatio.toFixed(2) + ":1 hold badge.");
    const evidence = process.env.M0211_EVIDENCE_DIR;
    for (const width of [320, 390, 430, 768, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 920 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "overflow at " + width);
      if (evidence && [390, 768, 1440].includes(width)) {
        await mkdir(evidence, { recursive: true });
        await page.screenshot({ path: join(evidence, "merchant-data-" + width + ".png"), fullPage: true });
      }
    }
    const staff = await context.session();
    await seedBrowserMember(context, a.tenant, staff, "MEMBER");
    const denied = await open(staff);
    await denied.getByRole("alert").getByText(/where you are an Owner/).waitFor();
    assert.equal(await denied.getByRole("button", { name: "Request export" }).count(), 0);
    assert.deepEqual(errors, []);
  });
});
