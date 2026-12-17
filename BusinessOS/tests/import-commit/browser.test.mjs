import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { client, commitFixture, createPreview, setup, withCommitWorker } from "./fixtures.mjs";

test("M028-06: responsive Owner approval, provenance, cancellation, resume and permissions", { timeout: 190_000 }, async t => {
  const fixture = commitFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces/imports", flags: { BUSINESSOS_STAGE_GOOGLE_AUTH: "0",
    BUSINESSOS_IMPORTS_FIXTURE_UI: "1", BUSINESSOS_IMPORT_COMMIT_FIXTURE_UI: "1" }, ...fixture.options },
  async (context, open) => {
    const { app, db, session } = context;
    await withCommitWorker(app, async (_service, startWorker) => {
      const a = await setup(context, fixture, "Tenant A"), staff = await session();
      await seedBrowserMember(context, a.tenant, staff, "MEMBER");
      const page = await open(a.actor), errors = [];
      const { origin } = new URL(page.url());
      const send = client(app, a.actor, origin);
      const sample = ["sku", "name", "unit"];
      const source = await createPreview(send, ["GOOD,Fixture,EA", "BAD,Invalid,UNKNOWN"], sample);
      const preview = "/workspaces/imports?job=" + source.ready.id;
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(origin + preview);
      await page.getByRole("link", { name: "Review and commit" }).press("Enter");
      await page.getByRole("heading", { name: "Review import" }).waitFor();
      const button = page.getByRole("button", { name: "Approve import" });
      await button.waitFor();
      assert.equal(await button.isEnabled(), false);
      await page.getByLabel("Rows to commit").selectOption("ELIGIBLE_ROWS_ONLY");
      const confirm = page.getByRole("checkbox", { name: /1 row to post and 1 row to exclude/ });
      await confirm.press("Space");
      assert.equal(await button.isEnabled(), true);
      const folder = process.env.M0208_EVIDENCE_DIR;
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const width of [320, 390, 430, 768, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "overflow at " + width);
        if (folder && [390, 768, 1440].includes(width)) {
          await mkdir(folder, { recursive: true });
          await page.evaluate(()=>globalThis.scrollTo({top:0,behavior:"instant"}));
          await page.screenshot({ path: join(folder, "import-review-" + width + ".png"), fullPage: true });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      const stop = await startWorker();
      try {
        await button.press("Enter");
        const heading = page.getByRole("heading", { name: "Products receipt" });
        await heading.waitFor();
        await page.waitForFunction(() => globalThis.document.activeElement.id === "receipt-title");
        await page.getByRole("status").getByText("Committed with exclusions", { exact: true }).waitFor();
        assert.match(page.url(), /receipt=/);
        await page.reload();
        await page.getByRole("list", { name: "Source rows" }).getByText("Row 2", { exact: true }).waitFor();
        await page.getByLabel("Row status").selectOption("EXCLUDED");
        const rows = page.getByRole("list", { name: "Source rows" });
        await rows.getByText("Row 3", { exact: true }).waitFor();
        assert.equal(await rows.getByText("Row 2", { exact: true }).count(), 0);
        if (folder) await page.screenshot({ path: join(folder, "import-receipt-1440.png"), fullPage: true });
        const denied = await open(staff);
        await denied.goto(page.url());
        await denied.getByRole("alert").getByText(/Select an authorized Owner/).waitFor();
        assert.equal(await denied.getByRole("list", { name: "Source rows" }).count(), 0);
      } finally { await stop(); }

      const next = await createPreview(send, ["CANCELLABLE,Fixture,EA"], sample);
      await page.goto(origin + "/workspaces/imports/commit?job=" + next.ready.id);
      await page.getByRole("checkbox", { name: /confirm/ }).check();
      await page.getByRole("button", { name: "Approve import" }).press("Enter");
      await page.getByRole("button", { name: "Cancel import" }).press("Enter");
      await page.getByRole("status").getByText("Cancelled", { exact: true }).waitFor();
      await db.query("UPDATE sessions SET idle_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [a.actor.sessionId]);
      await page.reload();
      await page.getByRole("alert").waitFor();
      assert.equal(await page.getByRole("list", { name: "Source rows" }).count(), 0);
      assert.deepEqual(errors, []);
    });
  });
});
