import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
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
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";

const execute = promisify(execFile);
const webRoot = fileURLToPath(new URL("../../apps/business-web/", import.meta.url));

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function available(port) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await globalThis.fetch("http://127.0.0.1:" + port + "/workspaces/branches", { signal: globalThis.AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* The loopback web process may still be starting. */ }
    await setTimeout(250);
  }
  throw new Error("The fixture web route did not start");
}

async function seedMembership(fixture, tenant, session, kind) {
  const membership = randomUUID();
  await fixture.db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,$4,now())",
    [membership, tenant, session.userId, kind]);
  await fixture.db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version) VALUES($1,$2,$3,$4,2)",
    [session.sessionId, session.userId, tenant, membership]);
  return membership;
}

test("M02.03 connected branch settings supports keyboard and scoped cashier views", { timeout: 200_000 }, async t => {
  const browserModule = process.env.M0202_PLAYWRIGHT_MODULE;
  if (!browserModule) return t.skip("Set M0202_PLAYWRIGHT_MODULE to the installed Playwright entrypoint.");
  const { chromium } = await import(pathToFileURL(resolve(browserModule)).href);
  const folder = await mkdtemp(join(tmpdir(), "businessos-m0203-browser-"));
  let child, proxy, browser;
  try {
    const keyPath = join(folder, "key.pem"), certPath = join(folder, "cert.pem");
    await execute(process.env.M0202_OPENSSL ?? "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes",
      "-keyout", keyPath, "-out", certPath, "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"],
    { windowsHide: true, timeout: 15_000 });
    const reservation = httpServer();
    const nextPort = await listen(reservation);
    await new Promise(resolve => reservation.close(resolve));
    child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(nextPort)], {
      cwd: webRoot, windowsHide: true, stdio: "ignore", env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
        BUSINESSOS_OWNER_AUTH_FIXTURE_UI: "1", BUSINESSOS_WORKSPACES_FIXTURE_UI: "1", BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI: "1" },
    });
    await available(nextPort);
    let apiPort;
    proxy = httpsServer({ key: await readFile(keyPath), cert: await readFile(certPath) }, (req, res) => {
      const port = req.url?.startsWith("/api/v1/") ? apiPort : nextPort;
      if (!port) { res.writeHead(503).end(); return; }
      const upstream = forward({
        host: "127.0.0.1", port, method: req.method, path: req.url,
        headers: { ...req.headers, "x-forwarded-proto": "https", connection: "close" },
      }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on("error", () => { if (!res.headersSent) res.writeHead(503).end(); else res.destroy(); });
      res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
      req.pipe(upstream);
    });
    const origin = "https://127.0.0.1:" + await listen(proxy);
    const tenant = randomUUID();
    const assignments = new Map();
    await withWorkspaceFixture({ origin, branchPolicy: async (_tx, id, membership) => ({
      canManage: id === tenant, branchIds: assignments.get(membership) ?? [],
    }) }, async fixture => {
      apiPort = fixture.app.getHttpServer().address().port;
      const owner = await fixture.session(), cashier = await fixture.session(undefined, false);
      await fixture.db.query("INSERT INTO tenants(id,display_name) VALUES($1,'Tenant A')", [tenant]);
      await seedMembership(fixture, tenant, owner, "OWNER");
      const member = await seedMembership(fixture, tenant, cashier, "MEMBER");
      browser = await chromium.launch({ headless: true });
      const sessionPage = async session => {
        const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
        await context.addCookies([{ name: "__Host-businessos-session", value: session.token, url: origin,
          httpOnly: true, secure: true, sameSite: "Lax" }]);
        const page = await context.newPage();
        await page.goto(origin + "/workspaces/branches", { waitUntil: "domcontentloaded" });
        return page;
      };
      const ownerPage = await sessionPage(owner);
      await ownerPage.getByText("No branches are available in this workspace.").waitFor();
      const add = async (code, branch) => {
        const create = ownerPage.getByRole("button", { name: "Create branch", exact: true });
        if (!await create.isVisible()) await ownerPage.getByText("Add branch", { exact: true }).click();
        await ownerPage.getByLabel("Branch code", { exact: true }).fill(code);
        await ownerPage.getByLabel("Branch name", { exact: true }).fill(branch);
        await ownerPage.getByLabel("Initial location code", { exact: true }).fill("MAIN");
        await ownerPage.getByLabel("Initial location name", { exact: true }).fill("Main warehouse");
        await create.focus();
        await ownerPage.keyboard.press("Enter");
        await ownerPage.getByRole("button", { name: "Open " + branch, exact: true }).waitFor();
      };
      await add("BR-A1", "First branch");
      await add("BR-A2", "Second branch");
      const open = ownerPage.getByRole("button", { name: "Open First branch", exact: true });
      await open.click();
      const heading = ownerPage.getByRole("heading", { name: "First branch", exact: true });
      await heading.waitFor();
      await ownerPage.waitForFunction(() => globalThis.document.activeElement?.textContent === "First branch");
      await ownerPage.getByLabel("register code", { exact: true }).fill("REG-A1");
      await ownerPage.getByLabel("register name", { exact: true }).fill("Cashier register");
      await ownerPage.getByLabel("Stock location", { exact: true }).selectOption({ label: "Main warehouse" });
      await ownerPage.getByRole("button", { name: "Create register", exact: true }).click();
      await ownerPage.getByText("Cashier register", { exact: true }).waitFor();
      for (const width of [390, 1280]) {
        await ownerPage.setViewportSize({ width, height: 844 });
        assert.ok(await ownerPage.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
      }
      const first = (await fixture.db.query("SELECT id FROM branches WHERE tenant_id=$1 AND code='BR-A1'", [tenant])).rows[0].id;
      assignments.set(member, [first]);
      const cashierPage = await sessionPage(cashier);
      await cashierPage.getByText("Read-only branch access.").waitFor();
      await cashierPage.getByRole("button", { name: "Open First branch", exact: true }).click();
      await cashierPage.getByText("Cashier register", { exact: true }).waitFor();
      assert.equal(await cashierPage.getByRole("button", { name: "Open Second branch", exact: true }).count(), 0);
      assert.equal(await cashierPage.getByRole("button", { name: "Create register", exact: true }).count(), 0);
      assert.equal((await fixture.db.query("SELECT count(*)::int AS count FROM cash_registers WHERE tenant_id=$1", [tenant])).rows[0].count, 1);
    });
  } finally {
    await browser?.close();
    proxy?.closeAllConnections();
    if (proxy?.listening) await new Promise(resolve => proxy.close(resolve));
    if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
    await rm(folder, { recursive: true, force: true });
  }
});
