import { Module } from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { AppModule } from "../app.module.js";
import { createProtectedApi } from "../create-api.js";
import type { ScopeOptions } from "../http/scoped.js";
import { loadSecurityConfig } from "../security/config.js";
import type { Environment } from "../security/config.js";
import type { SecurityDependencies } from "../security/protected.js";
import { OwnerAuthController, ownerConfig } from "./controller.js";
import { ownerKeyId } from "./crypto.js";
import { OwnerIdentity } from "./service.js";

export async function composeOwnerApi(
  identity: OwnerIdentity,
  trustedProxy: string,
  memberships: SecurityDependencies["memberships"] = async () => [],
  extend?: (identity: OwnerIdentity) => {
    module: Type; memberships: SecurityDependencies["memberships"]; scope: ScopeOptions;
  },
) {
  const options = identity.options;
  const feature = extend?.(identity);
  const ref = identity.stageGoogleOnly ? "stage/m02-owner-session" : "test/m02-owner-session";
  const keyVersion = ownerKeyId;
  const configEnv: Environment = {
    NODE_ENV: identity.stageGoogleOnly ? "production" : "test",
    BUSINESSOS_AUTH_MODE: "protected",
    BUSINESSOS_AUTH_ISSUER: identity.issuer,
    BUSINESSOS_AUTH_AUDIENCE: identity.audience,
    BUSINESSOS_AUTH_TRANSPORT: "bearer-with-cookie",
    BUSINESSOS_AUTH_HTTPS: "required",
    BUSINESSOS_AUTH_BROWSER_ORIGINS: options.origin,
    BUSINESSOS_AUTH_TRUSTED_PROXIES: trustedProxy,
    BUSINESSOS_AUTH_CURRENT_REF: ref,
    BUSINESSOS_AUTH_MAX_TOKEN_SECONDS: "300",
  };
  const config = loadSecurityConfig(configEnv);
  class OwnerModule {}
  Module({
    imports: feature ? [AppModule, feature.module] : [AppModule],
    controllers: [OwnerAuthController],
    providers: [{ provide: OwnerIdentity, useValue: identity }, { provide: ownerConfig, useValue: config }],
  })(OwnerModule);
  const { app } = await createProtectedApi(configEnv, {
    secrets: {
      resolve: async (name) => name === ref
        ? { status: "available", secret: { version: keyVersion, material: options.keys.jwt, validUntil: Math.floor(Date.now() / 1000) + 3600 } }
        : { status: "missing" },
      versionStatus: async (name, _purpose, version) => name === ref && version === keyVersion ? "active" : "revoked",
    },
    provider: {
      verify: async ({ credential, transport }) => {
        const verified = transport === "cookie" && await identity.fromAccess(credential);
        if (!verified) return { status: "denied" };
        return { status: "verified", identity: {
          issuer: identity.issuer, audience: identity.audience, providerSubject: verified.claims.sub,
          sessionId: verified.claims.sid, keyVersion, issuedAt: verified.claims.iat, expiresAt: verified.claims.exp,
          assurance: identity.elevated(verified.session) ? "elevated" : "standard", purpose: "tenant-session", transport,
        } };
      },
    },
    session: async (binding) => {
      const active = await identity.active(binding.sessionId);
      if (active?.user_id !== binding.providerSubject) return { status: "denied" };
      return {
        status: "active", binding, subject: active.user_id, purpose: "tenant-session", transport: "cookie",
        assurance: identity.elevated(active) ? "elevated" : "standard",
        expiresAt: Math.floor(+active.idle_expires_at / 1000),
        csrfDigest: createHash("sha256").update(identity.csrf(active.id, active.generation)).digest("hex"),
      };
    },
    memberships: feature?.memberships ?? memberships,
  }, OwnerModule, feature?.scope);
  if (!identity.stageGoogleOnly) app.useBodyParser("urlencoded", {
    type: (request: IncomingMessage) => request.url === "/api/v1/auth/google/callback"
      && request.headers["content-type"]?.split(";", 1)[0]?.toLowerCase() === "application/x-www-form-urlencoded",
    limit: 4096, extended: false, inflate: false, parameterLimit: 4,
  });
  return { app, identity };
}
