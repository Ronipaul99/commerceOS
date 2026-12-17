import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as httpServer, request as forward } from "node:http";
import { createServer as httpsServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";
import { withWorkspaceFixture } from "./fixture.mjs";

const execute = promisify(execFile);
const base = fileURLToPath(new URL("../../apps/business-web/", import.meta.url));

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function available(port) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await globalThis.fetch("http://127.0.0.1:" + port, { signal: globalThis.AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* The isolated Next.js process may still be starting. */ }
    await setTimeout(250);
  }
  throw new Error("The local Business Web server did not start");
}

const workspace = page => page.getByRole("region", { name: "Current workspace" });
const open = (page, label) => page.getByRole("button", { name: "Open " + label, exact: true });
const message = (page, words) => page.getByRole("status").filter({ hasText: words });

test("M02.02 connected mobile/desktop workspace switcher using real API and PostgreSQL", { timeout: 200_000 }, async (t) => {
  const browserModule = process.env.M0202_PLAYWRIGHT_MODULE;
  if (!browserModule) return t.skip("Set M0202_PLAYWRIGHT_MODULE to the installed Playwright module entrypoint.");
  const { chromium } = await import(pathToFileURL(resolve(browserModule)).href);
  const dir = await mkdtemp(join(tmpdir(), "businessos-m0202-browser-"));
  let proxy;
  let child;
  let browser;
  try {
    const keyFile = join(dir, "key.pem"), certFile = join(dir, "cert.pem");
    await execute(process.env.M0202_OPENSSL ?? "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes",
      "-keyout", keyFile, "-out", certFile, "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"],
    { windowsHide: true, timeout: 15_000 });
    const reservation = httpServer();
    const nextPort = await listen(reservation);
    await new Promise((release) => reservation.close(release));
    child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(nextPort)], {
      cwd: base, windowsHide: true, stdio: "ignore",
      env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
        BUSINESSOS_OWNER_AUTH_FIXTURE_UI: "1", BUSINESSOS_WORKSPACES_FIXTURE_UI: "1" },
    });
    await available(nextPort);
    let apiPort;
    proxy = httpsServer({ key: await readFile(keyFile), cert: await readFile(certFile) }, (req, res) => {
      const api = req.url?.startsWith("/api/v1/");
      const port = api ? apiPort : nextPort;
      if (!port) { res.writeHead(503).end(); return; }
      const upstream = forward({
        host: "127.0.0.1", port, method: req.method, path: req.url,
        headers: { ...req.headers, "x-forwarded-proto": "https", connection: "close" },
      }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on("error", () => {
        if (!res.headersSent) res.writeHead(503).end();
        else res.destroy();
      });
      res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
      req.pipe(upstream);
    });
    const origin = "https://127.0.0.1:" + await listen(proxy);
    await withWorkspaceFixture({ origin }, async (fixture) => {
      apiPort = fixture.app.getHttpServer().address().port;
      const actor = await fixture.session();
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({
        ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 },
      });
      await context.addCookies([{ name: "__Host-businessos-session", value: actor.token, url: origin,
        httpOnly: true, secure: true, sameSite: "Lax" }]);
      const page = await context.newPage();
      const url = origin + "/workspaces";
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Manage your Workspaces", exact: true }).waitFor();
      const name = page.getByRole("textbox", { name: "Workspace name" });
      await name.waitFor();
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);

      let lost = false;
      const loseCreate = async route => {
        const response = await route.fetch();
        assert.equal(response.status(), 201);
        lost = true;
        await route.abort("failed");
      };
      await page.route("**/api/v1/tenants", loseCreate);
      await name.fill("Tenant A");
      await name.press("Enter");
      await message(page, "We couldn’t confirm").waitFor();
      assert.equal(lost, true);
      await page.unroute("**/api/v1/tenants", loseCreate);
      await name.press("Enter");
      await open(page, "Tenant A").waitFor();
      assert.equal((await fixture.db.query("SELECT count(*)::int AS n FROM tenants WHERE display_name='Tenant A'")).rows[0].n, 1);
      await name.fill("Tenant B");
      await page.getByRole("button", { name: "Create draft" }).click();
      await open(page, "Tenant B").waitFor();
      const membership = (await fixture.db.query(
        "SELECT m.id FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id WHERE t.display_name=$1", ["Tenant A"],
      )).rows[0].id;

      let releaseA, requestedA, completedA;
      const held = new Promise(resolve => { releaseA = resolve; });
      const accepted = new Promise(resolve => { requestedA = resolve; });
      const finished = new Promise(resolve => { completedA = resolve; });
      const delayA = async route => {
        if (route.request().headers()["x-workspace-context-version"] !== "2") { await route.fallback(); return; }
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        assert.equal((await response.json()).tenant.displayName, "Tenant A");
        requestedA();
        await held;
        try { await route.fulfill({ response }); } catch { /* The old browser request was canceled. */ }
        finally { completedA(); }
      };
      await page.route("**/api/v1/tenants/current", delayA);
      try {
        await open(page, "Tenant A").press("Enter");
        await Promise.race([accepted, setTimeout(10_000).then(() => { throw new Error("Missing A summary request"); })]);
        await open(page, "Tenant B").click();
        await workspace(page).getByRole("heading", { name: "Tenant B" }).waitFor();
        releaseA();
        await finished;
        assert.equal(await workspace(page).getByRole("heading", { name: "Tenant B" }).count(), 1);
        assert.equal(await workspace(page).getByText("Tenant A", { exact: true }).count(), 0);
        await page.waitForFunction(() => globalThis.document.activeElement?.textContent === "Tenant B");
      } finally {
        releaseA();
        await page.unroute("**/api/v1/tenants/current", delayA);
      }

      const changed = await context.request.post(origin + "/api/v1/me/active-context", {
        headers: { Origin: origin, "If-Match": '"3"', "X-CSRF-Token": actor.csrf },
        data: { membershipId: membership },
      });
      assert.equal(changed.status(), 200);
      await open(page, "Tenant A").click();
      await message(page, "The selection changed").waitFor();
      await workspace(page).getByRole("heading", { name: "Tenant A" }).waitFor();

      for (const width of [430, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
      }
      fixture.ensureUnavailable("transaction");
      try {
        await page.getByRole("button", { name: "Refresh workspaces" }).click();
        await message(page, "temporarily unavailable").waitFor();
        assert.equal(await workspace(page).count(), 0);
      } finally { fixture.ensureUnavailable(false); }
      await context.close();
    });
  } finally {
    if (browser) await browser.close();
    if (proxy) {
      proxy.closeAllConnections();
      await new Promise(resolve => proxy.close(resolve));
    }
    if (child && child.exitCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
