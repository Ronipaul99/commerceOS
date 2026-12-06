import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { evidenceFixture, verifyContact } from "./fixtures.mjs";

test("M026-06: keyboard-first desktop and mobile setup, conflict recovery, resume and Owner-only access", { timeout: 190_000 }, async t => {
  const { tenants, options } = evidenceFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces/onboarding",
    flags: { BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_ONBOARDING_FIXTURE_UI: "1",
      BUSINESSOS_PROFILE_FIXTURE_UI: "1", BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI: "1" }, ...options },
    async (fixture, open) => {
      const id = randomUUID();
      await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [id]);
      tenants.set(id, { sku: randomUUID(), revision: 1 });
      const owner = await fixture.session(), staff = await fixture.session();
      await verifyContact(fixture, owner, "tenant-a-owner@example.test");
      await seedBrowserMember(fixture, id, owner, "OWNER");
      await seedBrowserMember(fixture, id, staff, "MEMBER");
      const page = await open(owner);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.getByRole("heading", { name: "Owner and business" }).waitFor();
      await page.getByLabel("Trade name").fill(" ");
      await page.getByRole("button", { name: "Save step" }).press("Enter");
      await page.getByText("Enter a valid trade name.", { exact: true }).waitFor();
      assert.equal(await page.getByRole("textbox", { name: /Trade name/ }).getAttribute("aria-invalid"), "true");
      await page.getByLabel("Trade name").fill("Tenant A Mobile");
      await page.getByLabel("Business type").selectOption("STOCK_TRACKED_TRADE");
      await page.getByRole("button", { name: "Save step" }).press("Enter");
      await page.getByText("Step saved.", { exact: true }).waitFor();
      assert.equal(await page.getByLabel("Verified required steps").getAttribute("value"), "1");
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
      await page.getByLabel("Setup step").selectOption("TEAM_CHANNELS");
      await page.getByRole("button", { name: "Skip staff invites" }).press("Enter");
      await page.getByText("Optional task skipped.", { exact: true }).waitFor();
      await page.getByRole("checkbox", { name: "Manual sales" }).check();
      await page.getByRole("button", { name: "Save step" }).click();
      await page.getByText("Step saved.", { exact: true }).waitFor();

      await page.setViewportSize({ width: 1280, height: 900 });
      const second = await open(owner);
      await second.setViewportSize({ width: 1280, height: 900 });
      await second.getByRole("button", { name: /Owner and business/ }).click();
      assert.equal(await second.getByLabel("Trade name").inputValue(), "Tenant A Mobile");
      await page.getByRole("button", { name: /Owner and business/ }).press("Enter");
      await page.waitForFunction(() => globalThis.document.activeElement?.id === "setup-heading");
      await page.getByLabel("Trade name").fill("Tenant A Desktop");
      await page.getByRole("button", { name: "Save step" }).press("Enter");
      await page.getByText("Step saved.", { exact: true }).waitFor();
      await second.getByLabel("Trade name").fill("Tenant A Reapplied");
      await second.getByRole("button", { name: "Save step" }).click();
      await second.getByRole("alert").waitFor();
      await second.getByRole("button", { name: "Load latest version" }).click();
      await second.getByText(/Review your inputs and save/).waitFor();
      assert.equal(await second.getByLabel("Trade name").inputValue(), "Tenant A Reapplied");
      await second.context().setOffline(true);
      await second.getByRole("button", { name: "Save step" }).click();
      await second.getByRole("alert").getByText(/connection was interrupted/).waitFor();
      await second.context().setOffline(false);
      await second.getByRole("button", { name: "Save step" }).click();
      await second.getByText("Step saved.", { exact: true }).waitFor();
      const teamStep = second.getByRole("navigation", { name: "Onboarding steps" })
        .getByRole("button", { name: /Team and sales channels/ });
      assert.match(await teamStep.textContent(), /Complete/);
      await second.getByRole("button", { name: /Go-live review/ }).press("Enter");
      tenants.get(id).unavailable = "TEAM_CHANNELS";
      await second.getByRole("button", { name: "Check readiness" }).press("Enter");
      await second.getByText("Complete the required checks to continue.", { exact: true }).waitFor();
      assert.match(await teamStep.textContent(), /Blocked/);
      assert.equal(await second.getByLabel("Verified required steps").getAttribute("value"), "1");
      delete tenants.get(id).unavailable;
      await second.getByRole("button", { name: "Check readiness" }).press("Enter");
      await second.getByText("Complete the required checks to continue.", { exact: true }).waitFor();
      assert.match(await teamStep.textContent(), /Complete/);
      assert.equal(await second.getByLabel("Verified required steps").getAttribute("value"), "2");
      assert.equal(await second.getByRole("button", { name: "Activate workspace" }).count(), 0);
      await second.getByRole("button", { name: "Legal and billing address", exact: true }).press("Enter");
      await second.getByRole("link", { name: "Open business profile" }).waitFor();
      const folder = process.env.M0206_EVIDENCE_DIR;
      if (folder) {
        await mkdir(folder, { recursive: true });
        await second.screenshot({ path: join(folder, "onboarding-desktop.png"), fullPage: true });
        await second.setViewportSize({ width: 390, height: 844 });
        await second.screenshot({ path: join(folder, "onboarding-mobile.png"), fullPage: true });
      }
      const denied = await open(staff);
      await denied.getByRole("alert").getByText(/authorized workspace Owner/).waitFor();
      assert.equal(await denied.getByLabel("Trade name").count(), 0);
      await fixture.db.query("UPDATE sessions SET idle_expires_at=now()-interval '1 second' WHERE id=$1", [owner.sessionId]);
      await second.getByRole("button", { name: "Save step" }).click();
      await second.getByRole("link", { name: "Sign in", exact: true }).waitFor();
      assert.equal(await second.getByLabel("Effective profile version").count(), 0);
      assert.deepEqual(errors, []);
    });
});
