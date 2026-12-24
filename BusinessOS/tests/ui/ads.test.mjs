import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { evidenceFixture, verifyContact } from "../onboarding/fixtures.mjs";
import { seedBrowserMember, withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";

const widths = [320, 390, 430, 768, 1280, 1440, 1920];
const screenshots = new Set([390, 768, 1440]);
const output = process.env.BUSINESSOS_ADS_EVIDENCE_DIR;
const canvas = "rgb(247, 248, 252)";
const authCanvas = canvas;
const white = "rgb(255, 255, 255)";
const brand = "rgb(22, 70, 245)";
const fixtureEmail = "tenant-a-owner@example.test";

async function verifyLayout(page, name, maxCardWidth) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const state = await page.evaluate(async () => {
      const { document, getComputedStyle, innerWidth } = globalThis;
      await document.fonts.ready;
      const shell = document.querySelector(".ads-product");
      const main = shell.matches("main") ? shell : shell.querySelector("main");
      const card = main.querySelector('section[aria-labelledby="auth-title"]');
      const style = getComputedStyle(shell);
      const backdrop = getComputedStyle(main);
      const cardStyle = card && getComputedStyle(card);
      return { overflow: document.documentElement.scrollWidth > innerWidth, canvas: style.backgroundColor,
        font: style.fontFamily, headings: document.querySelectorAll("main h1").length,
        backdrop: backdrop.backgroundImage, mainColor: backdrop.backgroundColor,
        card: cardStyle && { width: card.getBoundingClientRect().width,
          background: cardStyle.backgroundColor, shadow: cardStyle.boxShadow,
          start: parseFloat(cardStyle.paddingInlineStart), end: parseFloat(cardStyle.paddingInlineEnd),
          block: parseFloat(cardStyle.paddingBlockStart) } };
    });
    assert.equal(state.overflow, false, name + " at " + width + " px");
    assert.equal(state.canvas, canvas);
    assert.match(state.font, /^"?Inter"?/);
    assert.equal(state.headings, 1);
    if (maxCardWidth) assert.ok(state.card?.width <= maxCardWidth, name + " keeps its card width");
    if (state.card) {
      assert.equal(state.backdrop, "none");
      assert.equal(state.mainColor, authCanvas);
      assert.equal(state.card.background, white);
      assert.equal(state.card.shadow, "none");
      assert.equal(state.card.start, state.card.block + 4);
      assert.equal(state.card.end, state.card.block + 4);
    }
    if (output && screenshots.has(width)) {
      await mkdir(output, { recursive: true });
      await page.screenshot({ path: join(output, name + "-" + width + ".png"), fullPage: true });
    }
  }

  await page.setViewportSize({ width: 768, height: 640 });
  const zoomedOverflow = await page.evaluate(() => {
    const { document, innerWidth } = globalThis;
    const previousZoom = document.body.style.zoom;
    document.body.style.zoom = "2";
    try { return document.documentElement.scrollWidth > innerWidth; }
    finally { document.body.style.zoom = previousZoom; }
  });
  assert.equal(zoomedOverflow, false, name + " at 200% CSS zoom");
}

async function startApp(t, app, flags = {}) {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const { port } = reservation.address();
  await new Promise(close => reservation.close(close));
  const cwd = fileURLToPath(new URL("../../apps/" + app, import.meta.url));
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd, windowsHide: true, stdio: "ignore", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...flags } });
  t.after(async () => {
    if (child.exitCode !== null) return;
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  });
  const origin = "http://127.0.0.1:" + port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await globalThis.fetch(origin, { signal: globalThis.AbortSignal.timeout(1000) });
      if (response.ok) return origin;
    } catch { /* Wait for the loopback fixture process. */ }
    if (child.exitCode !== null) break;
    await setTimeout(250);
  }
  throw new Error("Could not start " + app);
}

test("ADS 1.0 access screens and web shells use the approved theme and reflow", { timeout: 150_000 }, async t => {
  const modulePath = process.env.M0202_PLAYWRIGHT_MODULE;
  if (!modulePath) return t.skip("Set M0202_PLAYWRIGHT_MODULE to the installed Playwright module entrypoint.");
  const { chromium } = await import(pathToFileURL(resolve(modulePath)).href);
  const [web, pos, admin] = await Promise.all([
    startApp(t, "business-web", { BUSINESSOS_STAGE_GOOGLE_AUTH: "1", BUSINESSOS_STAGE_PASSWORD_AUTH: "1" }),
    startApp(t, "pos"), startApp(t, "platform-admin"),
  ]);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.clock.install();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  // The browser exercises the real UI with local transport fixtures for stage-only responses.
  let intent, passwordSends = 0, completed;
  const setupId = randomUUID();
  const googleIntents = [];
  await page.route("**/api/v1/auth/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/password/start")) {
      passwordSends++;
      intent = route.request().postDataJSON().intent;
      if (passwordSends === 1) await setTimeout(1_200);
      return route.fulfill({ status: 202, json: { challengeId: randomUUID(), next: "ENTER_CODE" } });
    }
    if (path.endsWith("/google/start")) googleIntents.push(route.request().postDataJSON().intent);
    if (path.endsWith("/password/verify") && route.request().postDataJSON().code === "123456") {
      return route.fulfill({ json: { setupId, next: "SET_PASSWORD" } });
    }
    if (path.endsWith("/password/complete")) {
      completed = route.request().postDataJSON();
      return route.fulfill({ json: { next: "ACCOUNT" } });
    }
    if (path.endsWith("/google/outcome")) return route.fulfill({ json: { email: fixtureEmail } });
    if (path.endsWith("/password/finish")) return route.fulfill({ json: { next: "SIGN_IN" } });
    return route.fulfill({ status: 401, json: { code: "UNAUTHORIZED", message: "Authentication required.",
      requestId: randomUUID(), details: {} } });
  });

  await page.goto(web + "/sign-in");
  await page.getByRole("heading", { name: "Sign in to your account" }).waitFor();
  const submit = page.getByRole("button", { name: "Sign in", exact: true });
  assert.equal(await submit.evaluate(button => globalThis.getComputedStyle(button).backgroundColor), brand);
  await verifyLayout(page, "sign-in", 332);
  assert.ok(await page.evaluate(async () => {
    const { fonts } = globalThis.document;
    const [inter, bengali] = await Promise.all([fonts.load("14px Inter"), fonts.load("14px 'Noto Sans Bengali'", "ব্যবসা")]);
    return inter.some(face => face.status === "loaded") && bengali.some(face => face.status === "loaded");
  }));
  assert.equal(await page.getByRole("button", { name: "Continue with Google" }).count(), 1);
  assert.equal(await page.getByRole("button", { name: /Facebook|Apple/ }).count(), 0);
  const google = page.getByRole("button", { name: "Continue with Google" });
  await google.click();
  await page.getByRole("button", { name: "Dismiss Google error" }).click();
  assert.deepEqual(googleIntents, ["LOGIN"]);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok((await submit.boundingBox()).height >= 44);
  assert.equal(await submit.evaluate(button => globalThis.getComputedStyle(button).transitionDuration), "0s, 0s, 0s");
  await page.getByRole("textbox", { name: "Email address" }).fill(fixtureEmail);
  await page.getByRole("textbox", { name: "Email address" }).press("Tab");
  const password = page.getByLabel("Password", { exact: true });
  assert.ok(await password.evaluate(input => input === globalThis.document.activeElement
    && globalThis.getComputedStyle(input).outlineWidth === "2px"));
  await submit.press("Enter");
  await page.getByText("Enter your password.", { exact: true }).waitFor();
  assert.equal(await password.getAttribute("aria-invalid"), "true");
  const dismiss = page.getByRole("button", { name: "Dismiss password error" });
  assert.ok((await dismiss.boundingBox()).width >= 44);
  await dismiss.click();
  await page.waitForFunction(() => globalThis.document.activeElement?.id === "stage-password");
  await page.getByRole("button", { name: "Show password" }).click();
  assert.equal(await password.getAttribute("type"), "text");

  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.getByRole("heading", { name: "Reset your password" }).waitFor();
  const resetSteps = page.getByRole("list", { name: "Password reset steps" });
  assert.equal(await resetSteps.count(), 0);
  await verifyLayout(page, "reset-email", 332);
  await page.getByRole("button", { name: "Send verification code" }).click();
  await page.getByRole("heading", { name: "Verify your email", exact: true }).waitFor();
  assert.equal(intent, "RESET");
  const resetCode = page.getByLabel("One-time code");
  const resend = page.getByRole("button", { name: "Resend OTP", exact: true });
  await page.waitForFunction(() => globalThis.document.activeElement?.id === "owner-code");
  assert.equal(await resetCode.getAttribute("autocomplete"), "one-time-code");
  assert.equal(await page.locator("[data-active='true']").evaluate(cell => cell === cell.parentElement.firstElementChild
    && globalThis.getComputedStyle(cell).outlineWidth === "2px"), true);
  assert.ok(await resend.isDisabled());
  assert.match(await page.locator("time").textContent(), /^(01:00|00:59)$/);
  assert.equal(await page.getByText("te***@example.test", { exact: true }).count(), 1);
  assert.equal(await page.getByText(fixtureEmail, { exact: true }).count(), 0);
  await resetCode.pressSequentially("12");
  assert.equal(await page.locator("[data-active='true']").evaluate(cell => cell === cell.parentElement.children[2]), true);
  assert.equal(await page.getByLabel("New password", { exact: true }).count(), 0);
  await verifyLayout(page, "reset-code", 384);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok((await resetCode.boundingBox()).height >= 44);
  assert.ok((await resend.boundingBox()).height >= 44);
  await page.clock.fastForward(30_000);
  assert.ok(await resend.isDisabled());
  assert.equal(passwordSends, 1);
  await page.clock.fastForward(31_000);
  await page.waitForFunction(() => [...globalThis.document.querySelectorAll("button")].some(button =>
    button.textContent === "Resend OTP" && !button.disabled));
  await resend.press("Enter");
  await page.waitForFunction(() => globalThis.document.activeElement?.id === "owner-code");
  assert.equal(passwordSends, 2);
  assert.ok(await resend.isDisabled());
  assert.equal(await resetCode.inputValue(), "");
  await resetCode.evaluate(input => {
    const data = new globalThis.DataTransfer();
    data.setData("text/plain", "123-456");
    input.dispatchEvent(new globalThis.ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  assert.equal(await resetCode.inputValue(), "123456");
  await page.getByRole("button", { name: "Continue to password", exact: true }).click();
  await page.getByRole("heading", { name: "Set your password" }).waitFor();
  assert.equal(await page.getByLabel("One-time code").count(), 0);
  assert.equal(await resetSteps.locator('[aria-current="step"]').textContent(), "Password");
  assert.match(await page.getByLabel("New password", { exact: true }).getAttribute("aria-describedby"), /-help$/);
  await verifyLayout(page, "reset-password", 332);
  await page.getByLabel("New password", { exact: true }).fill("Synthetic-only-passphrase");
  const resetConfirmation = page.getByLabel("Confirm password", { exact: true });
  await resetConfirmation.fill("Different-passphrase");
  await page.getByRole("button", { name: "Reset password", exact: true }).click();
  await page.getByText("Passwords don’t match.", { exact: true }).waitFor();
  assert.equal(await resetConfirmation.getAttribute("aria-invalid"), "true");
  await resetConfirmation.fill("Synthetic-only-passphrase");
  await page.getByRole("button", { name: "Reset password", exact: true }).click();
  await page.getByRole("heading", { name: "Sign in to your account" }).waitFor();
  await page.getByText("Password changed. Sign in with your new password.", { exact: true }).waitFor();

  await page.goto(web + "/register");
  await verifyLayout(page, "register", 332);
  await google.click();
  await page.getByRole("button", { name: "Dismiss Google error" }).click();
  assert.deepEqual(googleIntents, ["LOGIN", "REGISTER"]);
  const signupSteps = page.getByRole("list", { name: "Signup steps" });
  assert.equal(await signupSteps.count(), 0);
  await page.getByRole("textbox", { name: "Email address" }).fill(fixtureEmail);
  await page.getByRole("button", { name: "Send verification code" }).click();
  await page.getByRole("heading", { name: "Verify your email", exact: true }).waitFor();
  assert.equal(intent, "REGISTER");
  await verifyLayout(page, "register-code", 384);
  await page.getByRole("button", { name: "Change email" }).click();
  await page.getByRole("heading", { name: "Create your account" }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Email address" }).inputValue(), fixtureEmail);
  await page.getByRole("button", { name: "Send verification code" }).click();
  await page.getByRole("heading", { name: "Verify your email", exact: true }).waitFor();
  await page.clock.fastForward(300_001);
  await page.getByText("Code expired. Request a new one.").waitFor();
  const verifyOtp = page.getByRole("button", { name: "Verify OTP", exact: true });
  assert.ok(await verifyOtp.isDisabled());
  assert.ok(await resend.isEnabled());
  await resend.click();
  await page.waitForFunction(() => globalThis.document.activeElement?.id === "owner-code");
  await page.getByLabel("One-time code").fill("654321");
  await verifyOtp.click();
  await page.getByText("That verification code is invalid or expired.").waitFor();
  assert.equal(await page.getByLabel("New password", { exact: true }).count(), 0);
  await page.getByLabel("One-time code").fill("123456");
  await verifyOtp.press("Enter");
  await page.getByRole("heading", { name: "Set your password" }).waitFor();
  assert.equal(await signupSteps.locator('[aria-current="step"]').textContent(), "Password");
  await page.getByLabel("Confirm password", { exact: true }).waitFor();
  await page.waitForFunction(() => globalThis.document.activeElement?.id === "stage-password");
  await verifyLayout(page, "register-password", 332);
  await page.getByLabel("New password", { exact: true }).fill("Synthetic-only-passphrase");
  await page.getByLabel("Confirm password", { exact: true }).fill("Different-passphrase");
  const create = page.getByRole("button", { name: "Create account", exact: true });
  await create.click();
  await page.getByText("Passwords don’t match.", { exact: true }).waitFor();
  assert.equal(completed, undefined);
  await page.getByLabel("Confirm password", { exact: true }).fill("Synthetic-only-passphrase");
  await create.click();
  await page.waitForURL(web + "/account");
  assert.deepEqual(completed, { setupId, password: "Synthetic-only-passphrase" });

  await page.goto(web + "/sign-in?result=existing-account");
  await page.getByRole("heading", { name: "An account already exists" }).waitFor();
  await verifyLayout(page, "sign-in-conflict", 332);
  await page.goto(web + "/account");
  await page.getByRole("heading", { name: "Your account" }).waitFor();
  await page.locator("#account-sign-in").waitFor();
  await verifyLayout(page, "account", 440);

  for (const [origin, title, name] of [[pos, "BusinessOS POS", "pos"], [admin, "Platform Admin", "platform-admin"]]) {
    await page.goto(origin);
    await page.getByRole("heading", { name: title }).waitFor();
    await verifyLayout(page, name);
  }
  const local = await startApp(t, "business-web", {
    BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_OWNER_AUTH_FIXTURE_UI: "1", BUSINESSOS_WORKSPACES_FIXTURE_UI: "1",
    BUSINESSOS_LOCAL_PASSWORD_AUTH: "1", BUSINESSOS_LOCAL_PASSKEYS_OPTIONAL: "1", BUSINESSOS_LOCAL_GOOGLE_AUTH: "1",
  });
  await page.unroute("**/api/v1/auth/**");
  await page.route("**/api/v1/auth/session", route => route.fulfill({ json: {
    state: "ACTIVE", assurance: "ELEVATED", csrfToken: "fixture-csrf",
    userId: randomUUID(), accessExpiresAt: new Date(Date.now() + 300_000).toISOString(),
  } }));
  for (const path of ["/sign-in", "/register"]) {
    await page.goto(local + path);
    await google.waitFor();
    await page.getByRole("textbox", { name: "Email address" }).waitFor();
  }
  await page.goto(local + "/account");
  await page.getByRole("link", { name: "Your workspaces", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: /passkey/i }).count(), 0);
  await page.locator("button[data-logout-all]").waitFor();
  assert.deepEqual(errors, []);
});

test("ADS 1.0 workspace settings reflow with a verified Owner and native PostgreSQL", { timeout: 190_000 }, async t => {
  const { tenants, grants, options } = evidenceFixture();
  await withWorkspaceBrowser(t, { path: "/workspaces", flags: {
    BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_WORKSPACES_FIXTURE_UI: "1", BUSINESSOS_PROFILE_FIXTURE_UI: "1",
    BUSINESSOS_ROLE_ADMIN_FIXTURE_UI: "1", BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI: "1", BUSINESSOS_ONBOARDING_FIXTURE_UI: "1",
  }, ...options, rolePolicy: async () => ({
    administerRoles: true, manageBranches: true, useOperationalPermissions: true, approvalUnitCodes: ["FIXTURE_UNIT"],
  }) }, async (fixture, open) => {
    const tenant = randomUUID(), owner = await fixture.session();
    await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
    const member = await seedBrowserMember(fixture, tenant, owner, "OWNER");
    await verifyContact(fixture, owner, fixtureEmail);
    tenants.set(tenant, { revision: 1, sku: randomUUID() });
    grants.set(member, { read: true, propose: true, submitProtected: true, review: true, reviewProtected: true, viewProtectedIndicators: true });
    const page = await open(owner);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const origin = new URL(page.url()).origin;
    const routes = [
      ["/workspaces", "Your workspaces", "workspaces"],
      ["/workspaces/branches", "No branches are available", "branches"],
      ["/workspaces/roles", "Assign a role", "roles"],
      ["/workspaces/profile", "No business profile is effective yet.", "business-profile"],
      ["/workspaces/onboarding", "Business details", "onboarding"],
      ["/recover", "Recover access", "recovery"],
    ];
    for (const [path, ready, name] of routes) {
      await page.goto(origin + path);
      await page.getByText(ready, { exact: ready !== "No branches are available" }).first().waitFor();
      await verifyLayout(page, name, name === "recovery" ? 332 : undefined);
    }
    assert.deepEqual(errors, []);
  });
});
