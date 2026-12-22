import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as httpServer, request as forward } from "node:http";
import { createServer as httpsServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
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

async function available(port, path) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await globalThis.fetch("http://127.0.0.1:" + port + path, { signal: globalThis.AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* Next.js may still be starting. */ }
    await setTimeout(250);
  }
  throw new Error("The fixture browser page did not start");
}

export async function seedBrowserMember(fixture, tenant, session, kind) {
  const id = randomUUID();
  await fixture.db.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES($1,$2,$3,$4,now())",
    [id, tenant, session.userId, kind]);
  await fixture.db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version) VALUES($1,$2,$3,$4,2)",
    [session.sessionId, session.userId, tenant, id]);
  return id;
}

export async function withWorkspaceBrowser(t, { path, flags, interactive = false, fixtureFactory = withWorkspaceFixture, ...options }, run) {
  const browserModule = process.env.M0202_PLAYWRIGHT_MODULE;
  if (!browserModule) return t.skip("Set M0202_PLAYWRIGHT_MODULE to the installed Playwright entrypoint.");
  const { chromium } = await import(pathToFileURL(resolve(browserModule)).href);
  const folder = await mkdtemp(join(tmpdir(), "businessos-workspace-browser-"));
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
        BUSINESSOS_OWNER_AUTH_FIXTURE_UI: "1", BUSINESSOS_WORKSPACES_FIXTURE_UI: "1", ...flags },
    });
    await available(nextPort, path);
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
    await fixtureFactory({ origin, ...options }, async fixture => {
      apiPort = fixture.app.getHttpServer().address().port;
      browser = await chromium.launch({ headless: !interactive });
      async function open(actor) {
        const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: interactive ? null : { width: 390, height: 844 } });
        if (actor) await context.addCookies([{ name: "__Host-businessos-session", value: actor.token, url: origin, httpOnly: true, secure: true, sameSite: "Lax" }]);
        const page = await context.newPage();
        await page.goto(origin + path, { waitUntil: "domcontentloaded" });
        return page;
      }
      await run(fixture, open);
    });
  } finally {
    await browser?.close();
    proxy?.closeAllConnections();
    if (proxy?.listening) await new Promise(resolve => proxy.close(resolve));
    if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
    await rm(folder, { recursive: true, force: true });
  }
}
