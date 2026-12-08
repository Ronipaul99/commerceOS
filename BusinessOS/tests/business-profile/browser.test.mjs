import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";

test("M02.05 connected browser submits and independently approves a masked profile change", { timeout: 190_000 }, async t => {
  const actors = new Map();
  await withWorkspaceBrowser(t, { path: "/workspaces/profile", flags: { BUSINESSOS_PROFILE_FIXTURE_UI: "1" },
    profilePolicy: async (_tx, _tenant, membership) => {
      const capabilities = actors.get(membership);
      return capabilities ? { capabilities, countryCodes: ["IN"] } : undefined;
    },
  }, async (fixture, open) => {
    const tenant = randomUUID();
    await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
    const owner = await fixture.session(), reviewer = await fixture.session();
    const ownerId = await seedBrowserMember(fixture, tenant, owner, "OWNER");
    const reviewerId = await seedBrowserMember(fixture, tenant, reviewer, "MEMBER");
    actors.set(ownerId, { read: true, propose: true, submitProtected: true, review: false, reviewProtected: false, viewProtectedIndicators: true });
    actors.set(reviewerId, { read: true, propose: false, submitProtected: false, review: true, reviewProtected: true, viewProtectedIndicators: true });
    const page = await open(owner);
    await page.getByText("No business profile is effective yet.").waitFor();
    await page.getByLabel("Trade name", { exact: true }).fill("Tenant A Trading");
    await page.getByLabel("Legal name", { exact: true }).fill("Tenant A Legal");
    await page.getByLabel("Locale", { exact: true }).fill("en-IN");
    await page.getByLabel("IANA time zone", { exact: true }).fill("Not/AZone");
    await page.getByLabel("Country code", { exact: true }).fill("IN");
    await page.getByLabel("Region", { exact: true }).fill("Fixture region");
    await page.getByLabel("City", { exact: true }).fill("Fixture city");
    await page.getByLabel("Address line 1", { exact: true }).fill("Fixture address");
    async function submit() {
      await page.getByRole("button", { name: "Review change" }).press("Enter");
      const preview = page.getByRole("dialog", { name: "Review profile change" });
      assert.equal(await preview.getByText("SYNTHETIC-BROWSER-REFERENCE-A", { exact: true }).count(), 0);
      await preview.getByRole("button", { name: "Submit for review" }).press("Enter");
    }
    await submit();
    await page.getByText("Enter a valid iana time zone.").waitFor();
    assert.equal(await page.locator(":focus").getAttribute("name"), "timeZone");
    await page.getByLabel("IANA time zone").fill("Asia/Kolkata");
    await page.getByLabel("Tax review posture").selectOption("REVIEW_REQUESTED");
    await page.getByLabel("Tax registration reference", { exact: true }).selectOption("REPLACE");
    const sensitive = "SYNTHETIC-BROWSER-REFERENCE-A";
    await page.getByLabel("New tax reference").fill(sensitive);
    await submit();
    await page.getByText("Change submitted for review.").waitFor();
    await page.getByRole("heading", { name: "Pending review" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Approve change" }).count(), 0);
    const review = await open(reviewer);
    await review.getByRole("button", { name: "Approve change" }).press("Enter");
    const confirmation = review.getByRole("dialog", { name: "Confirm approval" });
    await confirmation.waitFor();
    await review.keyboard.press("Escape");
    await confirmation.waitFor({ state: "hidden" });
    assert.equal((await fixture.db.query("SELECT count(*)::int AS n FROM business_profile_versions")).rows[0].n, 0);
    await review.getByRole("button", { name: "Approve change" }).press("Enter");
    await confirmation.getByRole("button", { name: "Confirm decision" }).press("Enter");
    await review.getByText("Change published.").waitFor();
    await page.getByRole("button", { name: "Reload profile" }).click();
    await page.getByRole("region", { name: "Effective profile" }).getByText("Tenant A Trading", { exact: true }).waitFor();
    await page.getByRole("heading", { name: "Version 1" }).waitFor();
    assert.equal(await page.getByText(sensitive, { exact: true }).count(), 0);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
    }
    const evidence = process.env.M0205_EVIDENCE_DIR;
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: join(evidence, "business-profile-desktop.png"), fullPage: true });
    }
  });
});
