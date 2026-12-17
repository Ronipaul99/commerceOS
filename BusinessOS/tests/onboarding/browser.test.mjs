import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { evidenceFixture, profile, verifyContact } from "./fixtures.mjs";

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
      const nav = page.getByRole("navigation", { name: "Onboarding steps" });
      const review = target => target.getByRole("navigation", { name: "Onboarding steps" }).getByRole("button", { name: "Review setup" });
      const business = target => target.getByRole("navigation", { name: "Onboarding steps" }).getByRole("button", { name: "Business details" });
      const next = target => target.getByRole("button", { name: "Next", exact: true });
      const back = target => target.getByRole("button", { name: "Back", exact: true });
      await page.getByRole("heading", { name: "Business details" }).waitFor();
      assert.equal(await nav.getByRole("button").count(), 4);
      assert.equal(await page.getByRole("link", { name: "Finish later" }).getAttribute("href"), "/workspaces");
      await page.getByLabel("Trade name").fill(" ");
      await next(page).press("Enter");
      await page.getByText("Enter a valid trade name.", { exact: true }).waitFor();
      assert.equal(await page.getByRole("textbox", { name: /Trade name/ }).getAttribute("aria-invalid"), "true");
      await page.getByLabel("Trade name").fill("Tenant A Mobile");
      await next(page).press("Enter");
      await page.getByRole("heading", { name: "Billing profile" }).waitFor();
      await page.waitForFunction(() => globalThis.document.activeElement?.id === "setup-heading");
      assert.equal(await page.getByRole("spinbutton").count(), 0);
      assert.equal(await next(page).isDisabled(), true);
      await back(page).press("Enter");
      assert.equal(await page.getByLabel("Trade name").inputValue(), "Tenant A Mobile");
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
      await review(page).click();
      assert.equal(await page.getByLabel("Verified required steps").getAttribute("value"), "1");
      await page.getByRole("button", { name: "Team and sales channels" }).click();
      assert.equal(await page.getByRole("button", { name: "Skip Staff invitations" }).isVisible(), false);
      await page.getByText("Set up later (optional)", { exact: true }).click();
      await page.getByRole("button", { name: "Skip Staff invitations" }).press("Enter");
      await page.getByText("Optional task skipped.", { exact: true }).waitFor();
      await page.getByRole("checkbox", { name: "Manual sales" }).check();
      await next(page).click();
      await page.getByRole("heading", { name: "Review setup" }).waitFor();

      await page.setViewportSize({ width: 1280, height: 900 });
      const second = await open(owner);
      await second.setViewportSize({ width: 1280, height: 900 });
      await business(second).click();
      assert.equal(await second.getByLabel("Trade name").inputValue(), "Tenant A Mobile");
      await business(page).press("Enter");
      await page.waitForFunction(() => globalThis.document.activeElement?.id === "setup-heading");
      await page.getByLabel("Trade name").fill("Tenant A Desktop");
      await next(page).press("Enter");
      await page.getByRole("heading", { name: "Billing profile" }).waitFor();
      await second.getByLabel("Trade name").fill("Tenant A Reapplied");
      await next(second).click();
      await second.getByRole("alert").waitFor();
      await second.getByRole("button", { name: "Load latest version" }).click();
      await second.getByText(/Review your inputs and save/).waitFor();
      assert.equal(await second.getByLabel("Trade name").inputValue(), "Tenant A Reapplied");
      await second.context().setOffline(true);
      await next(second).click();
      await second.getByRole("alert").getByText(/connection was interrupted/).waitFor();
      await second.context().setOffline(false);
      await next(second).click();
      await second.getByRole("heading", { name: "Billing profile" }).waitFor();
      await review(second).press("Enter");
      const teamCheck = second.getByRole("listitem").filter({ has: second.getByRole("button", { name: "Team and sales channels" }) });
      assert.match(await teamCheck.textContent(), /Verified/);
      tenants.get(id).unavailable = "TEAM_CHANNELS";
      await second.getByRole("button", { name: "Check readiness" }).press("Enter");
      await second.getByText("Complete the required checks to continue.", { exact: true }).waitFor();
      assert.match(await teamCheck.textContent(), /Evidence unavailable/);
      assert.equal(await second.getByLabel("Verified required steps").getAttribute("value"), "1");
      delete tenants.get(id).unavailable;
      await second.getByRole("button", { name: "Check readiness" }).press("Enter");
      await second.getByText("Complete the required checks to continue.", { exact: true }).waitFor();
      assert.match(await teamCheck.textContent(), /Verified/);
      assert.equal(await second.getByLabel("Verified required steps").getAttribute("value"), "2");
      assert.equal(await second.getByRole("button", { name: "Activate workspace" }).count(), 0);
      await second.getByRole("navigation", { name: "Onboarding steps" }).getByRole("button", { name: "Billing profile" }).press("Enter");
      await second.getByRole("link", { name: "Open business profile" }).waitFor();
      const folder = process.env.M0206_EVIDENCE_DIR;
      if (folder) {
        await mkdir(folder, { recursive: true });
        await second.screenshot({ path: join(folder, "onboarding-desktop.png"), fullPage: true });
        await second.setViewportSize({ width: 768, height: 1024 });
        assert.equal(await second.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
        await second.screenshot({ path: join(folder, "onboarding-tablet.png"), fullPage: true });
        await second.setViewportSize({ width: 390, height: 844 });
        await second.screenshot({ path: join(folder, "onboarding-mobile.png"), fullPage: true });
      }
      const denied = await open(staff);
      await denied.getByRole("alert").getByText(/authorized workspace Owner/).waitFor();
      assert.equal(await denied.getByLabel("Trade name").count(), 0);
      await business(second).click();
      await fixture.db.query("UPDATE sessions SET idle_expires_at=now()-interval '1 second' WHERE id=$1", [owner.sessionId]);
      await next(second).click();
      await second.getByRole("link", { name: "Sign in", exact: true }).waitFor();
      assert.equal(await second.getByLabel("Trade name").count(), 0);
      assert.deepEqual(errors, []);
    });
});


test("First owner entry starts or resumes setup and skips it after activation", { timeout: 180_000 }, async t => {
  const { tenants, grants, options } = evidenceFixture();
  const full = { read: true, propose: true, submitProtected: false, review: true, reviewProtected: false, viewProtectedIndicators: false };
  await withWorkspaceBrowser(t, { ...options, onboardingPolicy: { ...options.onboardingPolicy, entitled: () => true },
    path: "/workspaces?entry=setup", flags: {
      BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_ONBOARDING_FIXTURE_UI: "1",
      BUSINESSOS_PROFILE_FIXTURE_UI: "1", BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI: "1",
    } }, async (fixture, open) => {
    const owner = await fixture.session();
    await verifyContact(fixture, owner, "first-owner@example.test");
    const first = await open(owner);
    const origin = new URL(first.url()).origin;
    const capture = async (page, file) => {
      const folder = process.env.M0206_EVIDENCE_DIR;
      if (!folder) return;
      await mkdir(folder, { recursive: true });
      await page.screenshot({ path: join(folder, file + ".png") });
    };
    await first.getByRole("heading", { name: "Set up your business" }).waitFor();
    await first.setViewportSize({ width: 320, height: 844 });
    assert.ok(await first.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
    await capture(first, "first-workspace-320");
    await first.getByLabel("Workspace name").fill("First business");
    const creation = first.waitForResponse(resp => new URL(resp.url()).pathname === "/api/v1/tenants" && resp.status() === 201);
    await first.getByRole("button", { name: "Start setup" }).press("Enter");
    const { tenant, membership } = await (await creation).json();
    const sku = randomUUID();
    tenants.set(tenant.id, { sku, revision: 1 });
    grants.set(membership.id, full);
    await first.waitForURL(origin + "/workspaces/onboarding");
    await first.getByRole("heading", { name: "Business details" }).waitFor();
    await first.getByLabel("Trade name").fill("First Business Trading");
    await first.getByRole("button", { name: "Next", exact: true }).press("Enter");
    await first.getByRole("heading", { name: "Billing profile" }).waitFor();
    await first.getByRole("link", { name: "Finish later" }).click();
    await first.getByRole("region", { name: "Current workspace" }).getByRole("heading", { name: "First business" }).waitFor();
    assert.equal(new URL(first.url()).pathname, "/workspaces");

    const returningOwner = await fixture.session(owner.userId);
    const resumed = await open(returningOwner);
    await resumed.waitForURL(origin + "/workspaces/onboarding");
    await resumed.getByRole("heading", { name: "Billing profile" }).waitFor();
    await resumed.setViewportSize({ width: 768, height: 960 });
    assert.ok(await resumed.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
    await capture(resumed, "first-owner-resume-768");

    const request = async (page, actor, method, path, data, status, version) => {
      const response = await page.request.fetch(origin + "/api/v1/" + path, {
        method, data, headers: {
          Origin: origin, "X-Workspace-Context-Version": "2", "X-CSRF-Token": actor.csrf,
          "Idempotency-Key": randomUUID(), ...(version !== undefined ? { "If-Match": '"' + version + '"' } : {}),
        },
      });
      assert.equal(response.status(), status, path);
      return response.json();
    };
    const proposal = await request(resumed, returningOwner, "PATCH", "settings/business-profile", profile("First business"), 201);
    const reviewer = await fixture.session();
    const reviewerMembership = await seedBrowserMember(fixture, tenant.id, reviewer, "MEMBER");
    grants.set(reviewerMembership, full);
    const reviewerPage = await open(reviewer);
    await reviewerPage.getByRole("heading", { name: "Overview" }).waitFor();
    assert.equal(new URL(reviewerPage.url()).pathname, "/workspaces");
    assert.equal(await reviewerPage.getByRole("heading", { name: "Set up your workspace" }).count(), 0);
    await request(reviewerPage, reviewer, "POST", "settings/business-profile/proposals/" + proposal.id + "/decision",
      { action: "PUBLISH", reason: "APPROVED" }, 200, proposal.revision);
    const branch = await request(resumed, returningOwner, "POST", "settings/branches", {
      code: "MAIN", name: "Main", initialLocation: { code: "PRIMARY", name: "Primary", kind: "IN_STORE" },
    }, 201);
    const drafts = {
      LEGAL_ADDRESS: { profileVersion: 1 },
      BRANCH_LOCATIONS: { branchReference: branch.id, primaryStockLocationId: branch.primaryLocationId, fulfilmentOriginId: branch.fulfillmentOriginId },
      CATALOG_POLICIES: { catalogPolicyVersion: 1 },
      DATA_IMPORT: { firstSkuId: sku },
      PRICE_TAX_INVOICE: { pricingPolicyVersion: 1, profileVersion: 1, invoicePolicyVersion: 1 },
      PAYMENT_COLLECTIONS: { collectionPolicyVersion: 1 },
      FULFILMENT_RETURNS: { fulfilmentMode: "PICKUP", dispatchLocationId: branch.fulfillmentOriginId, returnsPolicyVersion: 1 },
      TEAM_CHANNELS: { manualSales: true },
    };
    let progress = await request(resumed, returningOwner, "GET", "onboarding", undefined, 200);
    for (const [step, draft] of Object.entries(drafts)) {
      progress = await request(resumed, returningOwner, "PATCH", "onboarding/steps/" + step,
        { action: "SAVE", draft }, 200, progress.revision);
    }
    await resumed.reload();
    await resumed.getByRole("button", { name: "Check readiness", exact: true }).click();
    await resumed.getByRole("checkbox", { name: "I reviewed the verified setup for this workspace." }).check();
    await resumed.getByRole("button", { name: "Activate workspace", exact: true }).click();
    await resumed.waitForURL(origin + "/workspaces");
    await resumed.getByText("Active workspace", { exact: true }).waitFor();

    const afterActivation = await open(await fixture.session(owner.userId));
    await afterActivation.setViewportSize({ width: 1440, height: 960 });
    await afterActivation.getByText("Active workspace", { exact: true }).waitFor();
    assert.equal(new URL(afterActivation.url()).pathname, "/workspaces");
    assert.equal(await afterActivation.getByRole("heading", { name: "Set up your workspace" }).count(), 0);
    assert.equal(await afterActivation.getByRole("link", { name: /Workspace setup Continue onboarding/ }).count(), 0);
    assert.equal((await fixture.db.query("SELECT count(*)::int AS total FROM onboarding_activation_audit WHERE tenant_id=$1",
      [tenant.id])).rows[0].total, 1);
    await capture(afterActivation, "first-owner-complete-1440");
  });
});
