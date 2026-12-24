import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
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
      const previewRows = page.getByRole("list", { name: "Preview rows" });
      const rowRequests = /\/api\/v1\/imports\/[^/]+\/rows(?:\?|$)/;
      await previewRows.getByText("Row 3", { exact: true }).waitFor();

      const recoveryWrites = [];
      const trackWrites = request => {
        if (new URL(request.url()).pathname.startsWith("/api/v1/imports/") && request.method() !== "GET") {
          recoveryWrites.push(request.method());
        }
      };
      page.on("request", trackWrites);
      await page.route(rowRequests, route => route.fulfill({ status: 503 }), { times: 1 });
      await page.getByLabel("Row status").selectOption("REJECTED");
      const rowRegion = page.getByRole("region", { name: "Preview row results" });
      await rowRegion.getByRole("alert").getByText("Preview rows could not be loaded.").waitFor();
      assert.equal(await rowRegion.getByText("Loading rows…").count(), 0);
      const retry = page.waitForResponse(response => rowRequests.test(response.url()) && response.ok());
      await rowRegion.getByRole("button", { name: "Retry loading rows" }).press("Enter");
      assert.equal(new URL((await retry).url()).searchParams.get("status"), "REJECTED");
      await previewRows.getByText("Row 3", { exact: true }).waitFor();

      await page.route(/\/api\/v1\/imports\/[^/]+\/errors$/, route => route.fulfill({ status: 409 }), { times: 1 });
      await page.getByRole("button", { name: "Download rejected rows" }).press("Enter");
      const reload = page.waitForResponse(response => rowRequests.test(response.url()) && response.ok());
      await page.getByRole("button", { name: "Reload import" }).press("Enter");
      assert.equal(new URL((await reload).url()).searchParams.get("status"), "REJECTED");
      await previewRows.getByText("Row 3", { exact: true }).waitFor();
      assert.equal(await previewRows.getByText("Row 2", { exact: true }).count(), 0);

      const singleRowPage = route => {
        const url = new URL(route.request().url());
        url.searchParams.set("limit", "1");
        return route.continue({ url: url.href });
      };
      await page.route(rowRequests, singleRowPage);
      await page.getByLabel("Row status").selectOption("");
      await previewRows.getByText("Row 2", { exact: true }).waitFor();
      const nextPage = page.getByRole("button", { name: "Next page" });
      await page.route(rowRequests, route => route.fulfill({ status: 503 }), { times: 1 });
      const failedPage = page.waitForResponse(response => rowRequests.test(response.url()) && response.status() === 503);
      await nextPage.click();
      const failedCursor = new URL((await failedPage).url()).searchParams.get("cursor");
      assert.ok(failedCursor);
      const retryPage = page.waitForResponse(response => rowRequests.test(response.url()) && response.ok());
      await rowRegion.getByRole("button", { name: "Retry loading rows" }).press("Enter");
      assert.equal(new URL((await retryPage).url()).searchParams.get("cursor"), failedCursor);
      await previewRows.getByText("Row 3", { exact: true }).waitFor();
      await page.unroute(rowRequests, singleRowPage);

      const acceptedQuery = /\/api\/v1\/imports\/[^/]+\/rows\?.*\bstatus=ACCEPTED\b/;
      const delayed = Promise.withResolvers(), release = Promise.withResolvers(), finished = Promise.withResolvers();
      await page.route(acceptedQuery, async route => {
        delayed.resolve();
        await release.promise;
        try {
          await route.fulfill({ json: { items: [{ rowNumber: 2, status: "ACCEPTED", values: { sku: "A-1" }, issues: [] }], nextCursor: null } });
        }
        finally { finished.resolve(); }
      }, { times: 1 });
      try {
        await page.getByLabel("Row status").selectOption("ACCEPTED");
        await delayed.promise;
        await page.getByLabel("Row status").selectOption("REJECTED");
        await previewRows.getByText("Row 3", { exact: true }).waitFor();
      } finally { release.resolve(); }
      await finished.promise;
      assert.equal(await previewRows.getByText("Row 2", { exact: true }).count(), 0);
      assert.deepEqual(recoveryWrites, []);
      page.off("request", trackWrites);

      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download rejected rows" }).press("Enter");
      assert.equal((await downloading).suggestedFilename(), "rejected-rows.csv");
      const folder = process.env.M0207_EVIDENCE_DIR;
      for (const width of [320, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
        if (folder && [390, 768, 1440].includes(width)) {
          await mkdir(folder, { recursive: true });
          await page.evaluate(()=>globalThis.scrollTo({top:0,behavior:"instant"}));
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
