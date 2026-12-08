import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { client } from "../import-commit/fixtures.mjs";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { auditFixture, branch, tenant, update } from "./fixtures.mjs";

function contrast({ color, background }) {
  const luminance = rgb => rgb.map(value => value / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const values = [luminance(color), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("M0210-06: responsive audit filtering, detail, CSV and Staff denial", { timeout: 190_000 }, async t => {
  const fixture = auditFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces/audit-history", flags: { BUSINESSOS_STAGE_GOOGLE_AUTH: "0",
    BUSINESSOS_AUDIT_HISTORY_FIXTURE_UI: "1" }, ...fixture.options }, async (context, open) => {
    const a = await tenant(context, fixture, "Tenant A", "https://workspace.example.test");
    const page = await open(a.actor), issues = [];
    page.on("pageerror", error => issues.push(error.message));
    a.send = client(context.app, a.actor, new URL(page.url()).origin);
    const a1 = await branch(context, a, "A1");
    await branch(context, a, "A2");
    await update(a, a1, "A1 North").expect(200);
    await page.reload();
    await page.getByRole("heading", { name: "Workspace activity" }).waitFor();

    await page.getByLabel("Category", { exact: true }).selectOption("INVENTORY");
    await page.getByRole("button", { name: "Apply filters" }).press("Enter");
    await page.getByText("No audit events match these filters.", { exact: true }).waitFor();
    await page.getByLabel("Category", { exact: true }).selectOption("SETTINGS");
    await page.getByLabel("Action", { exact: true }).selectOption("BRANCH_UPDATED");
    await page.getByLabel("Branch", { exact: true }).selectOption(a1.id);
    await page.getByRole("button", { name: "Apply filters" }).press("Enter");
    await page.getByRole("button", { name: "View Branch updated" }).press("Enter");
    await page.getByRole("heading", { name: "Branch updated" }).waitFor();
    await page.waitForFunction(() => globalThis.document.activeElement?.id === "audit-detail");
    await page.getByRole("list", { name: "Recorded changes" }).getByText("Label changed").waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => !globalThis.document.querySelector("#audit-filter-title + form button[type=submit]").disabled);
    const primary = await page.getByRole("button", { name: "Apply filters" }).evaluate(button => {
      const css = globalThis.getComputedStyle(button);
      const context = globalThis.document.createElement("canvas").getContext("2d");
      const rgb = color => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
      };
      return { color: rgb(css.color), background: rgb(css.backgroundColor) };
    });
    assert.ok(contrast(primary) >= 4.5, JSON.stringify(primary));
    t.diagnostic("Primary button text contrast: " + contrast(primary).toFixed(2) + ":1.");
    const folder = process.env.M0210_EVIDENCE_DIR;
    for (const width of [320, 390, 430, 768, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 920 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "overflow at " + width);
      if (folder && [390, 768, 1440].includes(width)) {
        await mkdir(folder, { recursive: true });
        await page.screenshot({ path: join(folder, "audit-history-" + width + ".png"), fullPage: true });
      }
    }
    await page.getByRole("button", { name: "Close event" }).press("Enter");
    await page.getByRole("heading", { name: "Branch updated" }).waitFor({ state: "detached" });
    await page.waitForFunction(() => globalThis.document.activeElement?.id === "audit-results");
    await page.getByRole("button", { name: "Export CSV" }).press("Enter");
    const downloadButton = page.getByRole("button", { name: "Prepare and download" });
    assert.equal(await downloadButton.isEnabled(), false);
    await page.getByRole("checkbox", { name: /Export audit events matching/ }).press("Space");
    const downloading = page.waitForEvent("download");
    await downloadButton.press("Enter");
    const download = await downloading;
    assert.equal(download.suggestedFilename(), "audit-history.csv");
    const csv = await readFile(await download.path(), "utf8");
    assert.ok(csv.includes("BRANCH_UPDATED") && !csv.includes("BRANCH_CREATED") && !csv.includes("A1 North"));
    await page.getByText("Audit history downloaded.", { exact: true }).waitFor();

    const staff = await context.session();
    await seedBrowserMember(context, a.tenant, staff, "MEMBER");
    const denied = await open(staff);
    await denied.getByRole("alert").getByText(/where you are an Owner/).waitFor();
    assert.equal(await denied.getByRole("button", { name: "Export CSV" }).count(), 0);
    assert.deepEqual(issues, []);
  });
});
