import assert from "node:assert/strict";
import { test } from "node:test";
import { URL } from "node:url";
import { deliverOwnerEmail, scheduleOwnerEmail } from "../../apps/api/dist/owner-auth/delivery.js";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";

test("Owner registration and repeat login reach workspace entry from fresh browsers", { timeout: 210_000 }, async t => {
  await withWorkspaceBrowser(t, {
    path: "/register", localPasswordEnabled: true,
    flags: {
      BUSINESSOS_STAGE_GOOGLE_AUTH: "0", BUSINESSOS_LOCAL_GOOGLE_AUTH: "1", BUSINESSOS_LOCAL_PASSWORD_AUTH: "1",
      BUSINESSOS_LOCAL_PASSKEYS_OPTIONAL: "1", BUSINESSOS_ONBOARDING_FIXTURE_UI: "1",
    },
    google: {
      origin: "https://accounts.google.com",
      start: ({ state }) => "https://accounts.google.com/fixture?state=" + state,
      exchange: async ({ code }) => code === "fixture"
        ? { subject: "browser-fixture", email: "google@example.test", authoritativeEmail: true } : undefined,
    },
  }, async ({ identity, db }, open) => {
    const email = "manual@example.test", password = "Synthetic orchard river 93";
    const page = await open();
    const origin = new URL(page.url()).origin;
    async function entered(current) {
      await current.getByRole("heading", { name: "Set up your business" }).waitFor({ timeout: 15_000 })
        .catch(async error => {
          t.diagnostic(new URL(current.url()).pathname + " " + await current.locator("h1, [role=status]").allTextContents());
          throw error;
        });
      const cookies = await current.context().cookies(origin);
      const jwt = cookies.find(item => item.name === "__Host-businessos-session");
      assert.ok(jwt?.secure && jwt.httpOnly && jwt.value.split(".").length === 3);
      assert.ok(!cookies.some(item => item.name === "__Host-businessos-setup"));
    }
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Send verification code" }).click();
    const input = page.getByLabel("One-time code");
    await input.waitFor();
    let otp;
    await scheduleOwnerEmail(identity, id => deliverOwnerEmail(identity, id, async mail => {
      if (mail.address === email) otp = mail.code;
    }));
    assert.ok(otp);
    await input.fill(otp === "000000" ? "111111" : "000000");
    await input.press("Enter");
    await page.getByText("That verification code is invalid or expired.").waitFor();
    await input.fill(otp);
    await input.press("Enter");
    await page.getByLabel("New password", { exact: true }).waitFor();
    assert.equal((await db.query("SELECT id FROM users")).rows.length, 0);
    await page.getByLabel("New password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await entered(page);

    const login = await open();
    await login.getByRole("link", { name: "Sign in", exact: true }).click();
    await login.getByRole("heading", { name: "Sign in to your account" }).waitFor();
    await login.getByLabel("Email address").fill(email);
    await login.getByLabel("Password", { exact: true }).fill(password);
    await login.getByRole("button", { name: "Sign in", exact: true }).click();
    await entered(login);

    // Only the external Google interaction is simulated. The real start and callback handle state and cookies.
    for (const path of ["/register", "/sign-in"]) {
      const current = await open();
      await current.route("https://accounts.google.com/**", route => {
        const state = new URL(route.request().url()).searchParams.get("state");
        return route.fulfill({ status: 302, headers: { location: origin + "/api/v1/auth/google/callback?code=fixture&state=" + state } });
      });
      if (path === "/sign-in") await current.goto(origin + path);
      await current.getByRole("button", { name: "Continue with Google" }).click();
      await entered(current);
    }
    const counts = await db.query("SELECT event, count(*)::int AS n FROM identity_audit GROUP BY event ORDER BY event");
    assert.deepEqual(counts.rows, [{ event: "LOGIN", n: 2 }, { event: "REGISTER", n: 2 }]);
    assert.equal((await db.query("SELECT id FROM tenant_memberships")).rows.length, 0);
  });
});
