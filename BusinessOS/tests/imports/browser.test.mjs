import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { authority, importFixture, withImportWorker } from "./fixtures.mjs";

test("M027-06: browser upload, mapping, preview, download and resume", { timeout: 190_000 }, async t => {
  const fixture = importFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces/imports",
    flags: { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_IMPORTS_FIXTURE_UI: "1" }, ...fixture.options },
  async ({ app, db, session }, open) => {
    await withImportWorker(app, async () => {
      const tenant = randomUUID(), owner = await session(), staff = await session();
      await db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
      fixture.authorities.set(tenant, authority());
      await seedBrowserMember({ db }, tenant, owner, "OWNER");
      await seedBrowserMember({ db }, tenant, staff, "MEMBER");
      const page = await open(owner), errors = [];
      page.on("pageerror", error => errors.push(error.message));
      const sample = Buffer.from("Item code,Display name,Unit\nA-1,A fixture,EA\nA-2,Second fixture,UNKNOWN");
      await page.getByLabel("Spreadsheet", { exact: true }).setInputFiles({ name: "catalog.csv", mimeType: "text/csv", buffer: sample });
      await page.getByRole("button", { name: "Upload spreadsheet" }).press("Enter");
      await page.getByRole("heading", { name: "Map columns" }).waitFor();
      assert.equal(await page.evaluate(() => globalThis.document.activeElement.id), "import-stage");
      await page.getByLabel("SKU", { exact: true }).selectOption({ label: "Item code" });
      await page.getByLabel("Name", { exact: true }).selectOption({ label: "Item code" });
      await page.getByLabel("Unit", { exact: true }).selectOption({ label: "Unit" });
      await page.getByRole("button", { name: "Run dry run" }).press("Enter");
      await page.getByRole("alert").getByText(/different column/).waitFor();
      await page.getByLabel("Name", { exact: true }).selectOption({ label: "Display name" });
      await page.getByRole("button", { name: "Run dry run" }).press("Enter");
      await page.getByRole("heading", { name: "Preview ready" }).waitFor();
      await page.getByRole("list", { name: "Preview rows" }).getByText("Row 3", { exact: true }).waitFor();
      await page.getByLabel("Row status").selectOption("REJECTED");
      await page.getByRole("list", { name: "Preview rows" }).getByText("Row 3", { exact: true }).waitFor();
      assert.equal(await page.getByRole("list", { name: "Preview rows" }).getByText("Row 2", { exact: true }).count(), 0);
      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download rejected rows" }).press("Enter");
      assert.equal((await downloading).suggestedFilename(), "rejected-rows.csv");
      const folder = process.env.M0207_EVIDENCE_DIR;
      for (const width of [320, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
        if (folder && [390, 768, 1440].includes(width)) {
          await mkdir(folder, { recursive: true });
          await page.screenshot({ path: join(folder, "import-preview-" + width + ".png"), fullPage: true });
        }
      }
      await page.reload();
      await page.getByRole("heading", { name: "Preview ready" }).waitFor();
      await page.getByRole("list", { name: "Preview rows" }).getByText("Row 2", { exact: true }).waitFor();
      const forbidden = await open(staff);
      await forbidden.getByRole("alert").getByText(/authorized workspace Owner/).waitFor();
      assert.equal(await forbidden.getByLabel("Spreadsheet", { exact: true }).count(), 0);
      await db.query("UPDATE sessions SET idle_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [owner.sessionId]);
      await page.reload();
      await page.getByRole("alert").getByRole("link", { name: "Sign in" }).waitFor();
      assert.equal(await page.getByRole("list", { name: "Preview rows" }).count(), 0);
      assert.deepEqual(errors, []);
    });
  });
});
