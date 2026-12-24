import { clearInterval, setInterval } from "node:timers";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import process from "node:process";
import { URL } from "node:url";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as httpServer, request as forward } from "node:http";
import { createServer as httpsServer, request as checkRequest } from "node:https";
import { createRequire } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { localGoogle, localGoogleOrigin } from "../../apps/api/dist/owner-auth/google-stage-provider.js";
import { createSyntheticWorkspaceApi } from "../../apps/api/dist/workspaces/synthetic.js";
import { deliverOwnerEmail, scheduleOwnerEmail } from "../../apps/api/dist/owner-auth/delivery.js";
import { startStaffDelivery } from "../../apps/api/dist/employees/delivery.js";
import { ImportService } from "../../apps/api/dist/imports/service.js";
import { ImportCommitService } from "../../apps/api/dist/import-commit/service.js";
import { MerchantReports } from "../../apps/api/dist/merchant-export/reports.js";
import { startImportWorker } from "../../apps/api/dist/imports/worker.js";
import { migrate, pool, verifySchema, withCluster } from "../../packages/database/fixtures/cluster.mjs";
import { adminUrl } from "../../packages/database/fixtures/target.mjs";
import { authority, importFixture } from "../../tests/imports/fixtures.mjs";
import { databaseAdapter } from "../../tests/workspaces/fixture.mjs";

import { configuration } from "../../tests/catalog-media/fixture.mjs";
import { ReservationExpiry, startExpiry } from "../../apps/api/dist/inventory/reservation-expiry.js";
import { StockSweep, startStockSweep } from "../../apps/api/dist/inventory/stock-sweep.js";
import {
  AdjustmentVerification, CountVerification, MonitorVerification, ReservationVerification, StockVerification,
  TransferVerification, startAdjustmentVerification, startCountVerification, startMonitorVerification,
  startReservationVerification, startStockVerification, startTransferVerification,
} from "../../apps/api/dist/inventory/verification.js";
import { BookingVerification, startBookingVerification } from "../../apps/api/dist/social-bookings/verification.js";
import { SocialVerification, startSocialVerification } from "../../apps/api/dist/social-sessions/verification.js";
import { QuotationVerification, startQuotationVerification } from "../../apps/api/dist/quotations/verification.js";
import { EnquiryVerification, startEnquiryVerification } from "../../apps/api/dist/enquiries/verification.js";
import { CustomerVerification, startCustomerVerification } from "../../apps/api/dist/customers/verification.js";
import { BillVerification, startBillVerification } from "../../apps/api/dist/supplier-bills/verification.js";
import { ReceiptVerification, startReceiptVerification } from "../../apps/api/dist/goods-receipts/verification.js";
import { PurchaseVerification, startPurchaseVerification } from "../../apps/api/dist/purchase-orders/verification.js";
import { marketCurrency } from "../../apps/api/dist/market-currency.js";
import { createLocalPolicies } from "./policies.mjs";

const smoke = process.argv.includes("--check");
const open = process.argv.includes("--open") && !smoke;
const requirePasskey = process.argv.includes("--require-passkey");
// In the startup check only, start before the access-token boundary so refresh can be tested without waiting.
let testTimeOffset = smoke ? -301_000 : 0;
const previewNow = () => new Date(Date.now() + testTimeOffset);
const run = promisify(execFile);
// Optional local-only credentials stay in this process. Do not pass them to Next or the browser.
const googleConfig = process.env.BUSINESSOS_LOCAL_GOOGLE_CONFIG;
async function configuredGoogle(path) {
  let config;
  try {
    config = JSON.parse(await readFile(path, "utf8"));
  } catch {
    // Parser diagnostics can include fragments of the client secret.
    return undefined;
  }
  if (![config?.clientId, config?.clientSecret, config?.allowedGmail].every(value => typeof value === "string")) {
    throw new Error("Local Google configuration requires clientId, clientSecret and allowedGmail.");
  }
  return localGoogle(config.clientId, config.clientSecret, config.allowedGmail);
}
const google = googleConfig ? await configuredGoogle(googleConfig) : undefined;
if (googleConfig && !google) throw new Error("Cannot read local Google configuration. Check the JSON file.");
const localEnvironment = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^DOCKER_(HOST|CONTEXT|TLS_VERIFY|CERT_PATH)$/i.test(name)));
const dockerCall = (args, env = localEnvironment) => run("docker", args, { env, timeout: 180_000, windowsHide: true });
const { stdout: currentContext } = await dockerCall(["context", "show"]);
const context = currentContext.trim();
const { stdout: inspected } = await dockerCall(["context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"]);
if (!/^npipe:\/\/\/\/\.\/pipe\/docker[\w.-]*$/i.test(inspected.trim())) {
  throw new Error("A local Windows Docker Desktop context is required.");
}
const docker = (args, env) => dockerCall(["--context", context, ...args], { ...localEnvironment, ...env });
const files = import.meta.dirname;
const temporary = await mkdtemp(join(tmpdir(), "businessos-local-"));
const certificate = join(temporary, "certificate.pem");
const keyFile = join(temporary, "certificate-key.pem");
const prefix = "businessos-local-e2e-" + randomBytes(6).toString("hex");
const inboxPath = "/_local/inbox/" + randomBytes(24).toString("hex");
const messages = new Map(), invitations = new Map();
let stopping = false;
process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });
const testAddress = /^[a-z0-9][a-z0-9._+-]*@example\.test$/i;
const workerStops = [];
const htmlHeaders = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY" };
const dockerNames = [];
let next, proxy;

function html(res, title, content, status = 200, headers = htmlHeaders) {
  res.writeHead(status, headers).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><h1>${title}</h1>${content}</html>`);
}

async function checkPasswordFlow(origin, cert) {
  const email = "local-check-" + randomBytes(4).toString("hex") + "@example.test";
  const password = "Local check " + randomBytes(12).toString("hex");
  const resetPassword = "Local reset " + randomBytes(12).toString("hex");

  function request(path, { json, cookie, requestOrigin = origin, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const payload = json && JSON.stringify(json);
      const req = checkRequest(origin + path, {
        ca: cert, family: 4, timeout: 5000, method: payload ? "POST" : "GET",
        headers: { ...headers, Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}),
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}) },
      }, response => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", chunk => { body += chunk; });
        response.on("end", () => resolve({ status: response.statusCode, body, cookies: response.headers["set-cookie"] ?? [] }));
      });
      req.on("error", reject);
      req.on("timeout", () => req.destroy(new Error("Local password smoke request timed out.")));
      req.end(payload);
    });
  }

  const auth = (path, options) => request("/api/v1/auth/" + path, options);
  const post = (path, json, cookie) => auth(path, { json, cookie });
  const browserCookie = (response, name) => {
    const value = response.cookies.find(header => header.startsWith(name + "="));
    assert.ok(value, "Expected " + name + " cookie");
    assert.ok(value.includes("; HttpOnly") && value.includes("; Secure"), "Auth cookie stays protected");
    return value.split(";")[0];
  };

  const signIn = await request("/sign-in");
  assert.match(signIn.body, /<input[^>]+type="password"/, "The local sign-in form renders a password field");
  for (const screen of [signIn, await request("/register")]) {
    assert.equal(screen.body.includes("Continue with Google"), Boolean(google));
  }
  if (google) {
    const start = await post("google/start", { intent: "REGISTER" });
    assert.equal(start.status, 201);
    const url = new URL(JSON.parse(start.body).authorizationUrl);
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("redirect_uri"), origin + "/api/v1/auth/google/callback");
  } else {
    assert.equal((await post("google/start", { intent: "REGISTER" })).status, 404);
  }
  assert.equal((await post("email/start", { intent: "REGISTER", email })).status, 404);
  assert.equal((await post("email/start", { intent: "LOGIN", email })).status, 404);
  assert.equal((await auth("password/start", { json: { intent: "REGISTER", email },
    requestOrigin: "https://other.example.test" })).status, 403);

  async function challenge(intent) {
    messages.delete(email);
    const response = await post("password/start", { intent, email });
    assert.equal(response.status, 202);
    await waitFor(() => messages.has(email), "Password code did not arrive in the local inbox.");
    return { id: JSON.parse(response.body).challengeId, code: messages.get(email).code,
      proof: browserCookie(response, "__Host-businessos-proof") };
  }

  const registration = await challenge("REGISTER");
  const signup = { challengeId: registration.id, code: registration.code };
  assert.equal((await post("password/verify", signup)).status, 401, "Code is browser-bound");
  const verified = await post("password/verify", signup, registration.proof);
  assert.equal(verified.status, 200);
  assert.equal(JSON.parse(verified.body).next, "SET_PASSWORD");
  assert.ok(!verified.cookies.some(value => value.startsWith("__Host-businessos-session=")));
  assert.equal((await post("password/verify", signup, registration.proof)).status, 401, "Code is single use");
  const setup = { setupId: JSON.parse(verified.body).setupId, password };
  const proof = registration.proof + "; " + browserCookie(verified, "__Host-businessos-setup");
  assert.equal((await post("password/complete", setup, registration.proof)).status, 401);
  const created = await post("password/complete", setup, proof);
  assert.equal(created.status, 200);
  assert.equal(JSON.parse(created.body).next, "ACCOUNT");
  assert.match(browserCookie(created, "__Host-businessos-session"), /^__Host-businessos-session=[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal((await post("password/complete", setup, proof)).status, 401, "Setup is single use");
  const login = await post("password/login", { email, password });
  assert.equal(login.status, 200);
  const session = browserCookie(login, "__Host-businessos-session");
  assert.match(session, /^__Host-businessos-session=[\w-]+\.[\w-]+\.[\w-]+$/, "Sign-in returns a JWT session cookie");
  const cookies = session + "; " + browserCookie(login, "__Host-businessos-refresh");
  const active = await auth("session", { cookie: cookies });
  assert.equal(active.status, 200);
  const assurance = requirePasskey ? "STANDARD" : "ELEVATED";
  assert.equal(JSON.parse(active.body).assurance, assurance);

  testTimeOffset = 0;
  const bootstrap = await auth("session", { cookie: cookies });
  assert.equal(bootstrap.status, 200);
  const expired = JSON.parse(bootstrap.body);
  assert.equal(expired.state, "REFRESH_REQUIRED", "Access JWT expires at the normal time");
  const refreshed = await auth("refresh", { json: {}, cookie: cookies, headers: { "X-CSRF-Token": expired.csrfToken } });
  assert.equal(refreshed.status, 204);
  const renewedSession = browserCookie(refreshed, "__Host-businessos-session");
  const renewed = JSON.parse((await auth("session", { cookie: renewedSession })).body);
  assert.equal(renewed.assurance, assurance, "Refresh honors the selected local passkey policy");
  const workspaces = await request("/api/v1/tenants", {
    json: { displayName: "Local password smoke workspace" }, cookie: renewedSession,
    headers: { "X-CSRF-Token": renewed.csrfToken, "Idempotency-Key": randomUUID() },
  });
  assert.equal(workspaces.status, requirePasskey ? 403 : 201, "Workspace creation follows the selected passkey policy");
  process.stdout.write(requirePasskey
    ? "Verified password sign-in and that privileged workspace creation still requires a passkey in opt-in mode.\n"
    : "Verified password sign-in, normal JWT refresh and workspace creation without a passkey.\n");
  const reset = await challenge("RESET");
  const changed = await post("password/finish", { challengeId: reset.id, code: reset.code, password: resetPassword }, reset.proof);
  assert.equal(changed.status, 200);
  assert.equal(JSON.parse(changed.body).next, "SIGN_IN");
  assert.equal((await auth("session", { cookie: renewedSession })).status, 401, "Reset revokes the active JWT session");
  assert.equal((await post("password/login", { email, password })).status, 401, "The old password is rejected");
  assert.equal((await post("password/login", { email, password: resetPassword })).status, 200, "The new password can sign in");
  process.stdout.write("Verified forgot-password delivery, reset, old-session revocation and sign-in with the new password.\n");
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function passkeysFor(origin) {
  const webauthn = createRequire(new URL("../../apps/api/package.json", import.meta.url))("@simplewebauthn/server");
  const rpId = new URL(origin).hostname;
  const base = (context, expectedType) => {
    assert.equal(context.origin, origin);
    assert.equal(context.rpId, rpId);
    return { expectedChallenge: context.challenge, expectedOrigin: origin, expectedRPID: rpId, expectedType,
      requireUserVerification: true };
  };
  return {
    async register(input, context) {
      try {
        const { verified, registrationInfo } = await webauthn.verifyRegistrationResponse({ ...base(context, "webauthn.create"),
          response: { ...input, clientExtensionResults: {} }, requireUserPresence: true, supportedAlgorithmIDs: [-7] });
        if (verified && registrationInfo.credential.id === input.id) {
          const { id, publicKey, counter } = registrationInfo.credential;
          return { id, publicKey: Buffer.from(publicKey), count: counter };
        }
      } catch { return undefined; }
    },
    async verify(input, context, known) {
      if (input.id !== known.id || (input.response.userHandle && input.response.userHandle !== context.userHandle)) return;
      try {
        const result = await webauthn.verifyAuthenticationResponse({ ...base(context, "webauthn.get"),
          response: { ...input, clientExtensionResults: {}, response: { ...input.response, userHandle: input.response.userHandle ?? undefined } },
          credential: { id: known.id, publicKey: Uint8Array.from(known.publicKey), counter: known.count } });
        if (result.verified) return result.authenticationInfo.newCounter;
      } catch { return undefined; }
    },
  };
}

async function listen(server, port = 0) {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function close(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if (await check()) return; } catch { /* Wait for the local service. */ }
    await sleep(300);
  }
  throw new Error(description);
}

async function container(suffix, port, image, args = [], env = process.env) {
  const name = prefix + "-" + suffix;
  await docker(["run", "--pull=missing", "--rm", "-d", "--name", name, "--label", "businessos.fixture=local-e2e", "-p", `127.0.0.1::${port}`, ...args, image], env);
  dockerNames.push(name);
  const { stdout } = await docker(["port", name, `${port}/tcp`]);
  assert.match(stdout.trim(), /^127\.0\.0\.1:\d+$/);
  return { name, address: stdout.trim() };
}

try {
  const password = randomBytes(24).toString("hex");
  await run(process.env.BUSINESSOS_LOCAL_OPENSSL ?? "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyFile,
    "-out", certificate, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"],
  { windowsHide: true, timeout: 15_000 });
  const cert = await readFile(certificate);
  const tls = { key: await readFile(keyFile), cert };
  const db = await container("postgres", 5432, "postgres:17.9-bookworm",
    ["-e", "POSTGRES_DB=m0104_admin", "-e", "POSTGRES_USER=m0104_admin", "-e", "POSTGRES_PASSWORD"],
    { POSTGRES_PASSWORD: password });
  const redis = await container("redis", 6379, "redis:7.4.8-alpine");
  await waitFor(async () => {
    await docker(["exec", db.name, "pg_isready", "-h", "127.0.0.1", "-U", "m0104_admin", "-d", "m0104_admin"]);
    return true;
  }, "Disposable PostgreSQL was not ready.");

  const reservation = httpServer();
  const webPort = await listen(reservation);
  await close(reservation);
  const flags = ["OWNER_AUTH", "WORKSPACES", "BRANCH_SETTINGS", "ROLE_ADMIN", "PROFILE", "ONBOARDING", "IMPORTS", "IMPORT_COMMIT",
    "EMPLOYEES", "AUDIT_HISTORY", "MERCHANT_EXPORT", "CATALOG_TAXONOMY", "CATALOG_PRODUCTS", "CATALOG_MEDIA",
    "PRICING", "INVENTORY", "RESERVATIONS", "ADJUSTMENTS", "COUNTS", "TRANSFERS", "STOCK_MONITOR", "SUPPLIERS", "PURCHASE_ORDERS", "GOODS_RECEIPTS", "SUPPLIER_BILLS", "CUSTOMERS", "ENQUIRIES", "QUOTATIONS", "SOCIAL_SESSIONS", "SOCIAL_BOOKINGS"];
  next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(webPort)], {
    cwd: join(files, "../../apps/business-web"), windowsHide: true, stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", BUSINESSOS_STAGE_GOOGLE_AUTH: "0",
      BUSINESSOS_STAGE_PASSWORD_AUTH: "0", BUSINESSOS_STAGE_ROLE_PILOT: "0", BUSINESSOS_STAGE_PASSWORD_LINK: "0",
      BUSINESSOS_LOCAL_GOOGLE_AUTH: google ? "1" : "0",
      BUSINESSOS_LOCAL_PASSWORD_AUTH: "1", BUSINESSOS_LOCAL_PASSKEYS_OPTIONAL: requirePasskey ? "0" : "1",
      ...Object.fromEntries(flags.map(flag => [`BUSINESSOS_${flag}_FIXTURE_UI`, "1"])) },
  });
  await waitFor(async () => {
    const response = await globalThis.fetch(`http://127.0.0.1:${webPort}/register`, { signal: globalThis.AbortSignal.timeout(1200) });
    await response.body?.cancel();
    return response.status === 200;
  }, "Business Web was not ready.");

  let apiPort, origin;
  proxy = httpsServer(tls, (req, res) => {
    if (req.method === "GET" && req.url === inboxPath) {
      const current = [...messages].filter(([, latest]) => latest.expires > Date.now());
      const content = current.map(([address, latest]) => `<li>${escapeHtml(address)} <strong>${latest.code}</strong> (received ${latest.time})</li>`).join("");
      const links = [...invitations.values()].map(({ email, url }) => `<li><a href="${escapeHtml(url)}">Accept invitation for ${escapeHtml(email)}</a></li>`).join("");
      html(res, "BusinessOS test inbox", `<p>Use @example.test addresses. This inbox receives local codes and invitations.</p><ul>${content}${links}</ul><p><a href="${inboxPath}">Refresh inbox</a></p>`);
      return;
    }
    const isApi = req.url.startsWith("/api/v1/");
    if (isApi && !apiPort) { res.writeHead(503).end(); return; }
    const upstream = forward({ host: "127.0.0.1", port: isApi ? apiPort : webPort, method: req.method, path: req.url,
      headers: { ...req.headers, "x-forwarded-proto": "https", connection: "close" } }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on("error", () => res.headersSent ? res.destroy() : res.writeHead(503).end());
    res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
    req.pipe(upstream);
  });
  origin = "https://localhost:" + await listen(proxy, google ? Number(new URL(localGoogleOrigin).port) : 0);

  const { Queue, Worker } = createRequire(new URL("../../apps/worker/package.json", import.meta.url))("bullmq");
  const connection = { host: "127.0.0.1", port: Number(redis.address.split(":").at(-1)), maxRetriesPerRequest: 1 };
  const target = adminUrl(`postgresql://m0104_admin:${password}@${db.address}/m0104_admin`);
  process.env.NODE_ENV = "test";
  await withCluster(target, async (_version, provision) => {
    const fixture = await provision();
    await migrate(fixture);
    await verifySchema(fixture);
    const connectionPool = pool(fixture.migrationUrl);
    await connectionPool.query(await readFile(join(files, "local-outbox-fixture.sql"), "utf8"));
    const { rows: [counts] } = await connectionPool.query("SELECT (SELECT count(*)::int FROM users) AS users,"
      + " (SELECT count(*)::int FROM tenants) AS tenants, (SELECT count(*)::int FROM _prisma_migrations WHERE finished_at IS NOT NULL) AS migrations");
    assert.equal(counts.users, 0);
    assert.equal(counts.tenants, 0);
    process.stdout.write(`Clean PostgreSQL fixture verified with ${counts.migrations} migrations, zero accounts and zero workspaces.\n`);
    const policies = await createLocalPolicies(connectionPool);
    const catalog = configuration();
    const keys = Object.fromEntries(["jwt", "csrf", "otp", "lookup", "sealing"].map(name => [name, randomBytes(32)]));
    const queue = new Queue(prefix, { connection });
    queue.on("error", () => {});
    let app, worker, timer;
    try {
      const driver = await queue.client;
      await driver.ping();
      const allowed = () => true;
      const importPolicy = {
        ...importFixture().options.importPolicy,
        entitled: allowed, commitEnabled: allowed,
        async readAuthority(tx, scope, kind) {
          const { rows } = await tx.query("SELECT id FROM stock_locations WHERE tenant_id=$1 AND branch_id=$2",
            [scope.tenantId, scope.branchId]);
          const { rows: catalog } = await tx.query(`SELECT v.normalized_sku AS sku, 0 AS scale FROM catalog_variants v
            JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
            WHERE v.tenant_id=$1 AND v.status='ACTIVE' AND p.status='ACTIVE'
            UNION ALL SELECT normal_key,quantity_scale FROM fixture_import_entities
            WHERE tenant_id=$1 AND namespace='CATALOG' AND NOT archived AND $2 <> 'OPENING_STOCK'`,
            [scope.tenantId, kind]);
          const { rows: contacts } = await tx.query(`SELECT normal_key FROM fixture_import_entities
            WHERE tenant_id=$1 AND namespace=$2 AND NOT archived`, [scope.tenantId, kind]);
          return authority({ currency: marketCurrency, locations: new Set(rows.map(row => row.id)), skus: new Set(catalog.map(row => row.sku)),
            skuQuantityScales: new Map(catalog.map(row => [row.sku, row.scale])),
            contactReferences: new Set(contacts.map(row => row.normal_key)) });
        },
      };
      const profilePolicy = async (tx, tenant, membership) => {
        const { rows: [actor] } = await tx.query("SELECT m.kind, m.user_id FROM tenant_memberships m"
          + " WHERE m.tenant_id=$1 AND m.id=$2 AND m.status='ACTIVE'", [tenant, membership]);
        if (!actor) return;
        const maker = actor.kind === "OWNER";
        const reviewer = !maker && await appIdentity.matchesStaffRecipient(tx, actor.user_id,
          appIdentity.staffRecipientDigest("reviewer@example.test"));
        return { countryCodes: ["IN", "US"], capabilities: { read: maker || reviewer, propose: maker, submitProtected: maker,
          review: reviewer, reviewProtected: reviewer, viewProtectedIndicators: maker || reviewer } };
      };
      const onboardingPolicy = { entitled: allowed, async evidence(tx, owner, step, draft) {
        if (step === "DATA_IMPORT") {
          const receipt = draft.committedImportId;
          const { rows: [evidence] } = receipt
            ? await tx.query("SELECT id,version FROM import_commits WHERE tenant_id=$1 AND id=$2 AND status IN ('COMMITTED','COMMITTED_WITH_EXCLUSIONS')", [owner.tenantId, receipt])
            : await tx.query("SELECT id, 'local' AS version FROM catalog_variants WHERE tenant_id=$1 AND id=$2 AND status='ACTIVE' UNION ALL SELECT id, source_commit_id::text FROM fixture_import_entities WHERE tenant_id=$1 AND id=$2 AND namespace='CATALOG' AND NOT archived", [owner.tenantId, draft.firstSkuId]);
          return evidence ? { state: "PASS", version: `${evidence.id}:${evidence.version}` } : { state: "REJECTED" };
        }
        const versions = { CATALOG_POLICIES: "catalogPolicyVersion", PRICE_TAX_INVOICE: "invoicePolicyVersion",
          PAYMENT_COLLECTIONS: "collectionPolicyVersion", FULFILMENT_RETURNS: "returnsPolicyVersion" };
        const field = versions[step];
        if (field && (draft[field] !== 1 || (step === "PRICE_TAX_INVOICE" && draft.pricingPolicyVersion !== 1))) return { state: "REJECTED" };
        return { state: "PASS", version: `${step}:local-fixture:1` };
      } };
      const rolePolicy = async () => ({ administerRoles: true, manageBranches: true, useOperationalPermissions: true, approvalUnitCodes: ["EA"] });
      let appIdentity;
      const composition = await createSyntheticWorkspaceApi({
        origin, keys, database: databaseAdapter(connectionPool), passkeys: passkeysFor(origin), localPasswordEnabled: true,
        localPasskeysOptional: !requirePasskey, clock: smoke ? previewNow : undefined,
        throttle: async (id, limit, window) => {
          const key = prefix + ":limit:" + id + ":" + Math.floor(+previewNow() / (window * 1000));
          const result = await driver.multi().incr(key).expire(key, window, "NX").exec();
          return !!result && result.every(([error]) => error === null) && Number(result[0][1]) <= limit;
        },
        google: google ?? {
          origin: "https://local-provider-disabled.invalid",
          start: () => { throw new Error("Use email registration and the local inbox."); },
          exchange: async () => undefined,
        },
      }, [], undefined, rolePolicy, profilePolicy, onboardingPolicy, importPolicy,
      { entitled: allowed }, { capture: allowed, read: allowed, export: allowed },
      { exportAllowed: allowed, privacyAllowed: allowed, customerNames: () => false, assess: async () => undefined,
        artifactKey: randomBytes(32), proofKey: randomBytes(32) },
      catalog.catalogPolicy, catalog.productPolicy, catalog.mediaPolicy, policies.pricing, policies.inventory, allowed, {
        unitFor: policies.inventory.unitFor,
        authorize: () => ({ version: 1, canApprove: true, reviewFromMinor: null }),
      }, allowed, allowed, allowed, allowed, allowed, allowed, allowed, {enabled:allowed,destination:allowed});
      app = composition.app;
      const identity = composition.identity;
      appIdentity = identity;
      worker = new Worker(prefix, job => deliverOwnerEmail(identity, job.data.deliveryId, async ({ address, code }) => {
        if (!testAddress.test(address)) throw new Error("Use an @example.test preview address.");
        assert.match(code, /^\d{6}$/);
        const now = new Date();
        messages.set(address, { code, expires: +now + 300_000, time: now.toISOString().slice(11, 19) + " UTC" });
      }), { connection: { ...connection, maxRetriesPerRequest: null } });
      worker.on("error", () => {});
      await worker.waitUntilReady();
      const workerConnection = { ...connection, maxRetriesPerRequest: null };
      workerStops.push(await startImportWorker(app.get(ImportService), workerConnection, prefix, randomBytes(32)));
      workerStops.push(await startImportWorker(app.get(ImportCommitService), workerConnection, prefix, randomBytes(32), "commit"));
      workerStops.push(await startImportWorker(app.get(MerchantReports), workerConnection, prefix, randomBytes(32), "merchant-export"));
      workerStops.push(await startStaffDelivery(identity, workerConnection, prefix, async message => {
        if (!testAddress.test(message.email) || new URL(message.url).origin !== origin) throw new Error("Use an @example.test preview address.");
        invitations.set(message.key, message);
      }));
      const workerKey = randomBytes(32);
      workerStops.push(await startExpiry(app.get(ReservationExpiry), workerConnection, prefix, workerKey));
      workerStops.push(await startStockSweep(app.get(StockSweep), workerConnection, prefix, workerKey));
      for (const [service, start] of [
        [StockVerification, startStockVerification], [ReservationVerification, startReservationVerification],
        [AdjustmentVerification, startAdjustmentVerification], [CountVerification, startCountVerification],
        [TransferVerification, startTransferVerification], [MonitorVerification, startMonitorVerification],
        [PurchaseVerification, startPurchaseVerification],
        [BillVerification, startBillVerification],
        [CustomerVerification, startCustomerVerification],
        [EnquiryVerification, startEnquiryVerification],
        [QuotationVerification, startQuotationVerification],
        [SocialVerification, startSocialVerification],
        [BookingVerification, startBookingVerification],
        [ReceiptVerification, startReceiptVerification],
      ]) {
        workerStops.push(await start(app.get(service), workerConnection, prefix, workerKey));
      }
      let scheduling = false;
      timer = setInterval(async () => {
        if (scheduling) return;
        scheduling = true;
        try {
          await scheduleOwnerEmail(identity, deliveryId => queue.add("deliver", { deliveryId },
            { jobId: "delivery-" + deliveryId, removeOnComplete: true, removeOnFail: true }));
        } catch { /* Retry the local schedule on the next poll. */ }
        finally { scheduling = false; }
      }, 750);
      await app.listen(0, "127.0.0.1");
      apiPort = app.getHttpServer().address().port;
      const verify = path => new Promise((resolve, reject) => {
        const req = checkRequest(origin + path, { ca: cert, family: 4, timeout: 5000 }, response => {
          response.resume();
          response.on("end", () => resolve(response.statusCode));
        });
        req.on("error", reject);
        req.on("timeout", () => req.destroy(new Error("Local readiness request timed out.")));
        req.end();
      });
      assert.equal(await verify("/register"), 200);
      assert.equal(await verify(inboxPath), 200);
      assert.equal(await verify("/api/v1/auth/session"), 401);
      const pages = ["/sign-in", "/recover", "/account", "/workspaces", ...[
        "suppliers", "purchase-orders", "goods-receipts", "supplier-bills", "customers", "enquiries", "quotations", "social-sessions", "social-bookings", "branches", "roles", "profile", "onboarding", "imports", "imports/commit?job=" + randomUUID(), "team", "audit-history",
        "data-and-privacy", "catalog", "products", "inventory", "inventory/reservations", "inventory/adjustments",
        "inventory/counts", "inventory/transfers", "inventory/monitor",
      ].map(path => "/workspaces/" + path)];
      for (const path of pages) assert.equal(await verify(path), 200, path);
      if (smoke) {
        await checkPasswordFlow(origin, cert);
        if (!requirePasskey) {
          await waitFor(async () => {
            const { rows } = await connectionPool.query("SELECT currency, exponent FROM pricing_policies");
            return rows.length > 0 && rows.every(row => row.currency === "INR" && row.exponent === 2);
          }, "New workspace did not receive the INR pricing policy.");
          process.stdout.write("Verified INR pricing with two decimal places for the new workspace.\n");
        }
      }
      process.stdout.write(`Verified ${pages.length} web routes, the local inbox and a signed-out session.\n`);
      if (!smoke && !stopping) {
        process.stdout.write("BusinessOS    " + origin + "/sign-in\n");
        process.stdout.write("Local inbox   " + origin + inboxPath + "\n");
        process.stdout.write("Register with an @example.test address and set a password. Press Ctrl+C to stop and discard this run's data.\n");
        if (open) {
          const certKey = new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" });
          const pin = createHash("sha256").update(certKey).digest("base64");
          const edge = join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
          const browser = spawn(edge, [
            "--user-data-dir=" + join(temporary, "edge"), "--ignore-certificate-errors-spki-list=" + pin,
            "--no-first-run", "--no-default-browser-check", origin + "/sign-in", origin + inboxPath,
          ], { stdio: "ignore", detached: true });
          browser.on("error", () => process.stderr.write("Edge could not open. Use the URLs above.\n"));
          browser.unref();
        }
        while (!stopping) await sleep(500);
      }
    } finally {
      clearInterval(timer);
      await policies.close();
      await Promise.allSettled(workerStops.map(stop => stop()));
      if (app) await app.close();
      if (worker) await worker.close();
      await queue.close();
      await connectionPool.end();
    }
  });
} catch (error) {
  const message = error.message.includes("postgresql:") ? "The disposable database could not be prepared." : error.message;
  process.stderr.write(message + "\n");
  process.exitCode = 1;
} finally {
  if (proxy) await close(proxy);
  if (next?.exitCode === null) {
    const exited = once(next, "exit");
    next.kill();
    await exited;
  }
  for (const name of dockerNames) await docker(["stop", name]).catch(() => undefined);
  await rm(certificate, { force: true });
  await rm(keyFile, { force: true });
}
