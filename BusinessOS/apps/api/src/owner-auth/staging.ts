import { readFile } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { Redis } from "ioredis";
import { Pool } from "pg";
import { stagingRoleFeature } from "../workspaces/staging.js";
import { composeOwnerApi } from "./composition.js";
import { stageOrigin, stagingGoogle } from "./google-stage-provider.js";
import { OwnerIdentity } from "./service.js";
import { runPasswordEmailWorker } from "./stage-email.js";
import { stageRolePilot } from "./stage-role-pilot.js";
import type { Database, OwnerIdentityOptions } from "./types.js";

const keyNames = ["jwt", "csrf", "otp", "lookup", "sealing"] as const;
type Keys = OwnerIdentityOptions["keys"];

async function mounted(name: string) {
  const value = (await readFile("/run/businessos-owner-stage/" + name, "utf8")).trim();
  if (!value || value.length > 4096) throw new Error("Invalid staging secret file");
  return value;
}

function readKeys(value: string): Keys {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Object.keys(parsed).length !== keyNames.length) throw new Error("Invalid staging keys");
  return Object.fromEntries(keyNames.map(name => {
    const bytes = (parsed as Record<string, unknown>)[name];
    if (typeof bytes !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(bytes)) throw new Error("Invalid staging key");
    return [name, Buffer.from(bytes, "base64url")];
  })) as Keys;
}

async function start() {
  const trustedProxy = process.env.OWNER_STAGE_PROXY_IP ?? "";
  if (process.env.NODE_ENV !== "production" || process.env.BUSINESSOS_STAGE_GOOGLE_AUTH !== "1" || !isIPv4(trustedProxy)) {
    throw new Error("Staging profile is disabled");
  }
  const [clientId, clientSecret, allowedGmail, password, keysSource] = await Promise.all([
    mounted("google-client-id"), mounted("google-client-secret"), mounted("allowed-gmail"), mounted("database-password"), mounted("keys.json"),
  ]);
  const google = stagingGoogle(clientId, clientSecret, allowedGmail);
  const stagePasswordEnabled = process.env.BUSINESSOS_STAGE_PASSWORD_AUTH === "1";
  const stagePasswordLinkEnabled = process.env.BUSINESSOS_STAGE_PASSWORD_LINK === "1";
  const rolePilotEnabled = process.env.BUSINESSOS_STAGE_ROLE_PILOT === "1";
  if (rolePilotEnabled && !stagePasswordEnabled) throw new Error("Staging passkey contact delivery is unavailable");
  const keys = readKeys(keysSource);
  const rolePilot = rolePilotEnabled ? stageRolePilot(await mounted("role-pilot.json"), keys.lookup) : undefined;
  const passkeys = rolePilot ? (await import("./stage-passkeys.js")).stagePasskeys
    : { register: async () => undefined, verify: async () => undefined };
  const pool = new Pool({ host: "auth-postgres", port: 5432, database: "businessos_owner_stage", user: "m0201_runtime",
    password, max: 4, connectionTimeoutMillis: 1800, statement_timeout: 1800 });
  pool.on("error", () => console.error("Staging owner database connection unavailable"));
  const redis = new Redis({ host: "auth-redis", port: 6379, lazyConnect: true, enableOfflineQueue: false,
    connectTimeout: 1800, commandTimeout: 1200, maxRetriesPerRequest: 0 });
  redis.on("error", () => {});
  const database: Database = {
    query: async (sql, args) => pool.query(sql, args),
    async transaction(action) {
      const tx = await pool.connect();
      try {
        await tx.query("BEGIN");
        const result = await action({ query: async (sql, args) => tx.query(sql, args) });
        await tx.query("COMMIT");
        return result;
      } catch (error) {
        await tx.query("ROLLBACK");
        throw error;
      } finally { tx.release(); }
    },
  };
  let app: Awaited<ReturnType<typeof composeOwnerApi>>["app"] | undefined;
  let stopEmail: (() => Promise<void>) | undefined;
  const close = async () => {
    try { await app?.close(); await stopEmail?.(); }
    finally { redis.disconnect(); await pool.end(); }
  };
  try {
    await pool.query("SELECT 1 FROM sessions LIMIT 1");
    if (rolePilot) {
      const { rowCount } = await pool.query("SELECT id FROM tenants WHERE id=ANY($1::uuid[]) AND status <> 'SUSPENDED'", [rolePilot.tenantIds]);
      if (rowCount !== rolePilot.tenantIds.length) throw new Error("Staging role pilot tenants are unavailable");
      await pool.query("SELECT 1 FROM role_templates LIMIT 1");
    }
    await redis.connect();
    await redis.ping();
    const identity = new OwnerIdentity({
      origin: stageOrigin, keys, google, database, stagePasswordEnabled, stagePasswordLinkEnabled, stageRolePilot: rolePilot, passkeys,
      async throttle(id, limit, period) {
        const key = "owner-stage:" + id + ":" + Math.floor(Date.now() / (period * 1000));
        const count = await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
          1, key, String(period));
        return typeof count === "number" && count <= limit;
      },
    }, "stage-google");
    if (stagePasswordEnabled) {
      await pool.query("SELECT identity_id FROM owner_password_credentials LIMIT 1");
      stopEmail = await runPasswordEmailWorker(identity, await mounted("email-compartment"));
    }
    ({ app } = await composeOwnerApi(identity, trustedProxy, undefined, rolePilot ? stagingRoleFeature : undefined));
    await app.listen(3001, "0.0.0.0");
    process.once("SIGTERM", () => { void close(); });
    process.once("SIGINT", () => { void close(); });
  } catch {
    await close();
    throw new Error("Staging owner auth prerequisites unavailable");
  }
}

start().catch(() => {
  console.error("Staging owner auth startup refused");
  process.exitCode = 1;
});
