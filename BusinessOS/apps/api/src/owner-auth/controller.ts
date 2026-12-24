import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, Inject, NotFoundException, Post, Req, Res,
  ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { PublicRoute } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import type { ProtectedConfig } from "../security/config.js";
import { secured, serializeSessionCookie, sessionCookieName } from "../security/http.js";
import { randomProof, seal, unseal, uuid } from "./crypto.js";
import { passwordInput } from "./password.js";
import { emailAddress, OwnerIdentity } from "./service.js";
import type { EmailPurpose } from "./types.js";

export const ownerConfig = Symbol("owner-auth-config");
const refreshCookie = "__Host-businessos-refresh";
const googleCookie = "__Host-businessos-google";
const googleOutcomeCookie = "__Host-businessos-google-outcome";
const googleOutcomePurpose = "google-existing-account";
const googleOutcomeLifetime = 120;
const setupCookie = "__Host-businessos-setup";
const proofCookie = "__Host-businessos-proof";
const linkGoogleCookie = "__Host-businessos-link-google";
const linkProofCookie = "__Host-businessos-link-proof";
const opaque = /^[A-Za-z0-9_-]{43}$/;
const cookieValue = /^[A-Za-z0-9._~-]{1,2048}$/;
const googleCode = /^[A-Za-z0-9._~/-]{1,1024}$/;
const unauthorized = () => new UnauthorizedException();

function fields(value: unknown, ...names: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException();
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== names.length || names.some(name => !Object.hasOwn(record, name))) {
    throw new BadRequestException();
  }
  return record;
}

function string(value: unknown, pattern: RegExp) {
  if (typeof value !== "string" || !pattern.test(value)) throw new BadRequestException();
  return value;
}

function credentialInput(value: unknown, registration: boolean) {
  const input = fields(value, "id", "rawId", "type", "response");
  if (input.type !== "public-key") throw new BadRequestException();
  const id = string(input.id, /^[A-Za-z0-9_-]{1,1024}$/);
  if (id !== string(input.rawId, /^[A-Za-z0-9_-]{1,1024}$/)) throw new BadRequestException();
  const keys = registration ? ["clientDataJSON", "attestationObject"] : ["clientDataJSON", "authenticatorData", "signature", "userHandle"];
  const response = fields(input.response, ...keys);
  for (const field of keys) {
    if (field === "userHandle" && response[field] === null) continue;
    string(response[field], /^[A-Za-z0-9_-]{1,16384}$/);
  }
  return { id, rawId: id, type: "public-key", response };
}

function header(req: ContractRequest, name: string) {
  const values = req.rawHeaders.reduce<string[]>((items, entry, index) => {
    if (index % 2 === 0 && entry.toLowerCase() === name) items.push(req.rawHeaders[index + 1]!);
    return items;
  }, []);
  if (values.length > 1) throw new BadRequestException();
  return values[0];
}

function cookie(req: ContractRequest, name: string) {
  const matches = (req.headers.cookie ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(name + "="));
  if (matches.length > 1) throw unauthorized();
  const value = matches[0]?.slice(name.length + 1);
  if (value !== undefined && !cookieValue.test(value)) throw unauthorized();
  return value;
}

function set(res: ServerResponse, ...cookies: string[]) {
  const previous = res.getHeader("set-cookie");
  res.setHeader("Set-Cookie", [...(Array.isArray(previous) ? previous : []), ...cookies]);
}
function cookieHeader(name: string, value = "", maxAge = 0, sameSite = "Lax") {
  return name + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=" + sameSite + "; Max-Age=" + String(maxAge);
}
function finish(res: ServerResponse, session: { access: string; refresh: string }) {
  set(res, serializeSessionCookie(session.access), cookieHeader(refreshCookie, session.refresh, 900));
}
function clear(res: ServerResponse) {
  set(res, cookieHeader(sessionCookieName), cookieHeader(refreshCookie), cookieHeader(proofCookie),
    cookieHeader(setupCookie), cookieHeader(linkGoogleCookie), cookieHeader(linkProofCookie), cookieHeader(googleOutcomeCookie));
}
function redirect(res: ServerResponse, location: string) {
  res.statusCode = 303;
  res.setHeader("Location", location);
  res.end();
}

@PublicRoute()
@Controller("api/v1/auth")
export class OwnerAuthController {
  constructor(@Inject(OwnerIdentity) private readonly identity: OwnerIdentity,
    @Inject(ownerConfig) private readonly config: ProtectedConfig) {}

  private requireSynthetic() {
    if (this.identity.stageGoogleOnly) throw new NotFoundException();
  }

  private passwordBoundary(req: ContractRequest) {
    if (!this.identity.passwordEnabled) throw new NotFoundException();
    this.write(req);
  }

  private requirePasswordLink() {
    if (!this.identity.stagePasswordLinkEnabled) throw new NotFoundException();
  }

  private boundary(req: ContractRequest, origin?: string) {
    if (!secured(req, this.config) || header(req, "authorization") !== undefined
        || (origin && header(req, "origin") !== origin)) throw new ForbiddenException();
  }

  private write(req: ContractRequest, origin = this.identity.options.origin, type = "application/json") {
    this.boundary(req, origin);
    if (header(req, "content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== type) {
      throw new HttpException("Unsupported media type", 415);
    }
  }

  private async limit(req: ContractRequest, operation: string, limit: number) {
    const network = req.socket.remoteAddress;
    if (!network) throw new ServiceUnavailableException();
    if (!await this.identity.limit(operation + ":" + network, limit, 60)) {
      throw new HttpException("Too many requests", 429);
    }
  }

  private async session(req: ContractRequest) {
    const token = cookie(req, sessionCookieName);
    const found = await this.identity.fromAccess(token);
    if (!token || !found) throw unauthorized();
    this.identity.requireCsrf(found.session.id, found.session.generation, header(req, "x-csrf-token"));
    return { ...found, token };
  }

  private async passkeySession(req: ContractRequest) {
    if (this.identity.stageGoogleOnly && !this.identity.stageRolePilot) throw new NotFoundException();
    this.write(req);
    const result = await this.session(req);
    if (this.identity.stageGoogleOnly && !await this.identity.stageRoleOwner(result.session.user_id)) throw new ForbiddenException();
    return result;
  }

  private binding(req: ContractRequest, res?: ServerResponse) {
    const previous = cookie(req, proofCookie);
    const existing = previous && opaque.test(previous) ? previous : undefined;
    if (!res) {
      if (!existing) throw unauthorized();
      return existing;
    }
    const proof = existing ?? randomProof();
    set(res, cookieHeader(proofCookie, proof, 300));
    return proof;
  }

  @Post("google/start")
  async googleStart(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.write(req);
    if (this.identity.localPasswordEnabled && !this.identity.googleRedirectEnabled) throw new NotFoundException();
    await this.limit(req, "google-start", 20);
    const intent = fields(body, "intent").intent;
    if (intent !== "REGISTER" && intent !== "LOGIN") throw new BadRequestException();
    const binding = randomProof();
    const authorizationUrl = await this.identity.startGoogle(intent, binding);
    set(res, cookieHeader(googleCookie, binding, 300, this.identity.googleRedirectEnabled ? "Lax" : "None"));
    if (this.identity.stageGoogleOnly) set(res, cookieHeader(googleOutcomeCookie));
    return { authorizationUrl };
  }

  @Post("google/callback")
  async googleCallback(@Body() body: unknown, @Req() req: ContractRequest, @Res() res: ServerResponse) {
    if (this.identity.googleRedirectEnabled) throw new NotFoundException();
    this.write(req, this.identity.options.google.origin, "application/x-www-form-urlencoded");
    await this.limit(req, "google-finish", 30);
    const binding = cookie(req, googleCookie);
    if (!binding || !opaque.test(binding)) throw unauthorized();
    const hasCode = Boolean(body && typeof body === "object" && Object.hasOwn(body, "code"));
    const input = fields(body, "state", hasCode ? "code" : "error");
    const state = string(input.state, opaque);
    const code = hasCode ? string(input.code, googleCode) : undefined;
    const proof = randomProof();
    const result = await this.identity.finishGoogle(state, binding, code, proof, randomUUID());
    set(res, cookieHeader(googleCookie, "", 0, "None"));
    if (result === "CONFIRM_EMAIL") {
      set(res, cookieHeader(proofCookie, proof, 300));
      redirect(res, "/register?step=verify-email");
    } else if (result && typeof result === "object" && "session" in result) {
      finish(res, result);
      redirect(res, "/account");
    } else redirect(res, "/sign-in?result=retry");
  }

  @Get("google/callback")
  async stageGoogleCallback(@Req() req: ContractRequest, @Res() res: ServerResponse) {
    if (!this.identity.googleRedirectEnabled) throw new NotFoundException();
    this.boundary(req);
    await this.limit(req, "google-finish", 30);
    const raw = req.url ?? "";
    if (raw.length > 4096 || !raw.startsWith("/api/v1/auth/google/callback?")) throw new BadRequestException();
    const parameters = new URL(raw, this.identity.options.origin).searchParams;
    for (const field of ["state", "code", "error", "iss"]) {
      if (parameters.getAll(field).length > 1) throw new BadRequestException();
    }
    const state = string(parameters.get("state"), opaque);
    const issuer = parameters.get("iss");
    if (issuer && issuer !== this.identity.options.google.origin) throw new BadRequestException();
    if (parameters.has("code") === parameters.has("error")) throw new BadRequestException();
    const code = parameters.has("code") ? string(parameters.get("code"), googleCode) : undefined;
    if (this.identity.stagePasswordLinkEnabled) {
      const linkBinding = cookie(req, linkGoogleCookie);
      if (linkBinding && opaque.test(linkBinding)) {
        const proof = randomProof();
        const linked = await this.identity.finishGooglePasswordLink(state, linkBinding, code, proof);
        if (linked !== undefined) {
          set(res, cookieHeader(linkGoogleCookie));
          if (linked) set(res, cookieHeader(linkProofCookie, proof, 300));
          redirect(res, linked ? "/account?password=verify" : "/account?password=retry");
          return;
        }
      }
    }
    const binding = cookie(req, googleCookie);
    if (!binding || !opaque.test(binding)) throw unauthorized();
    const result = await this.identity.finishGoogle(state, binding, code, randomProof(), randomUUID());
    set(res, cookieHeader(googleCookie));
    if (result === "SIGN_UP") {
      redirect(res, "/register?step=google");
    } else if (result && typeof result === "object" && "existingEmail" in result) {
      const proof = seal(this.identity.keys.sealing, googleOutcomePurpose, {
        email: result.existingEmail, expiresAt: +this.identity.now() + googleOutcomeLifetime * 1_000,
      });
      set(res, cookieHeader(googleOutcomeCookie, proof.toString("base64url"), googleOutcomeLifetime, "Strict"));
      redirect(res, "/sign-in?result=existing-account");
    } else if (result && typeof result === "object" && "session" in result) {
      finish(res, result);
      redirect(res, this.identity.localPasswordEnabled && this.identity.elevated(result.session)
        ? "/workspaces?entry=setup" : "/account");
    } else redirect(res, "/sign-in?result=retry");
  }

  @Get("google/outcome")
  @Header("Cache-Control", "no-store")
  async stageGoogleOutcome(@Req() req: ContractRequest) {
    if (!this.identity.stagePasswordEnabled) throw new NotFoundException();
    this.boundary(req);
    const origin = header(req, "origin");
    if (origin && origin !== this.identity.options.origin) throw new ForbiddenException();
    const proof = cookie(req, googleOutcomeCookie);
    if (!proof) throw unauthorized();
    try {
      const outcome = unseal<{ email: string; expiresAt: number }>(
        this.identity.keys.sealing, googleOutcomePurpose, Buffer.from(proof, "base64url"),
      );
      if (outcome.expiresAt > +this.identity.now()) return { email: outcome.email };
    } catch { /* An invalid outcome never discloses an address. */ }
    throw unauthorized();
  }

  @Post("email/start")
  @HttpCode(202)
  async emailStart(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.requireSynthetic();
    this.write(req);
    await this.limit(req, "email-start", 15);
    const continuation = Boolean(body && typeof body === "object" && "intent" in body && body.intent === "CONFIRM_GOOGLE_EMAIL");
    const input = continuation ? fields(body, "intent") : fields(body, "intent", "email");
    const { intent } = input;
    if (this.identity.localPasswordEnabled && (intent === "REGISTER" || intent === "LOGIN")) throw new NotFoundException();
    if (intent !== "REGISTER" && intent !== "LOGIN" && intent !== "RECOVER" && intent !== "CONFIRM_GOOGLE_EMAIL") {
      throw new BadRequestException();
    }
    const purpose: EmailPurpose = intent === "RECOVER" ? "RECOVER_EMAIL" : intent;
    return this.identity.startEmail(purpose, continuation ? undefined : string(input.email, /^.{3,254}$/),
      this.binding(req, continuation ? undefined : res));
  }

  @Post("password/start")
  @HttpCode(202)
  async passwordStart(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.passwordBoundary(req);
    await this.limit(req, "password-start", 12);
    const { email, intent } = fields(body, "email", "intent");
    if (intent !== "REGISTER" && intent !== "RESET") throw new BadRequestException();
    return this.identity.startEmail(intent === "REGISTER" ? "PASSWORD_REGISTER" : "PASSWORD_RESET",
      emailAddress(string(email, /^.{3,254}$/)).toLowerCase(), this.binding(req, res));
  }

  @Post("password/verify")
  @HttpCode(200)
  async passwordVerify(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.passwordBoundary(req);
    await this.limit(req, "password-verify", 15);
    const { challengeId, code } = fields(body, "challengeId", "code");
    const setupId = string(challengeId, uuid);
    const binding = this.binding(req);
    const proof = await this.identity.verifyPasswordSignup(setupId, string(code, /^\d{6}$/), binding);
    if (!proof) throw unauthorized();
    set(res, cookieHeader(proofCookie, binding, 300), cookieHeader(setupCookie, proof, 300, "Strict"));
    return { setupId, next: "SET_PASSWORD" };
  }

  @Post("password/complete")
  @HttpCode(200)
  async passwordComplete(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.passwordBoundary(req);
    await this.limit(req, "password-finish", 15);
    const { setupId, password } = fields(body, "setupId", "password");
    const proof = cookie(req, setupCookie);
    if (!proof || !opaque.test(proof)) throw unauthorized();
    const result = await this.identity.completePasswordSignup(string(setupId, uuid), proof,
      this.binding(req), passwordInput(password, true), randomUUID());
    if (!result) throw unauthorized();
    set(res, cookieHeader(proofCookie), cookieHeader(setupCookie));
    finish(res, result);
    return { next: "ACCOUNT" };
  }

  @Post("password/finish")
  @HttpCode(200)
  async passwordFinish(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.passwordBoundary(req);
    await this.limit(req, "password-finish", 15);
    const { challengeId, code, password } = fields(body, "challengeId", "code", "password");
    const verified = await this.identity.finishPassword(string(challengeId, uuid), string(code, /^\d{6}$/),
      this.binding(req), passwordInput(password, true), randomUUID());
    if (!verified) throw unauthorized();
    set(res, cookieHeader(proofCookie));
    if (verified === "SIGN_IN") { clear(res); return { next: "SIGN_IN" }; }
    finish(res, verified);
    return { next: "ACCOUNT" };
  }

  @Post("password/login")
  @HttpCode(200)
  async passwordLogin(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.passwordBoundary(req);
    await this.limit(req, "password-login", 25);
    const { email, password } = fields(body, "email", "password");
    const session = await this.identity.loginPassword(string(email, /^.{3,254}$/), passwordInput(password), randomUUID());
    if (!session) throw unauthorized();
    finish(res, session);
    return { next: "ACCOUNT" };
  }

  @Get("password/link/status")
  @Header("Cache-Control", "no-store")
  async passwordLinkStatus(@Req() req: ContractRequest) {
    this.requirePasswordLink();
    const origin = header(req, "origin");
    this.boundary(req, origin === undefined ? undefined : this.identity.options.origin);
    const { session } = await this.session(req);
    const proof = cookie(req, linkProofCookie);
    return { state: await this.identity.passwordLinkStatus(session, proof && opaque.test(proof) ? proof : undefined) };
  }

  @Post("password/link/start")
  async passwordLinkStart(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.requirePasswordLink();
    this.write(req);
    fields(body);
    await this.limit(req, "password-link-start", 10);
    const { session } = await this.session(req);
    const binding = randomProof();
    const authorizationUrl = await this.identity.startPasswordLink(session, binding);
    if (!authorizationUrl) throw unauthorized();
    set(res, cookieHeader(linkGoogleCookie, binding, 300));
    return { authorizationUrl };
  }

  @Post("password/link/finish")
  @HttpCode(200)
  async passwordLinkFinish(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.requirePasswordLink();
    this.write(req);
    await this.limit(req, "password-link-finish", 10);
    const { session } = await this.session(req);
    const proof = cookie(req, linkProofCookie);
    if (!proof || !opaque.test(proof)) throw unauthorized();
    const { code, password } = fields(body, "code", "password");
    if (!await this.identity.finishPasswordLink(session, proof, string(code, /^\d{6}$/), passwordInput(password, true), randomUUID())) {
      throw unauthorized();
    }
    clear(res);
    return { next: "SIGN_IN" };
  }

  @Post("email/verify")
  @HttpCode(200)
  async emailVerify(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.requireSynthetic();
    this.write(req);
    await this.limit(req, "email-verify", 30);
    const { challengeId, code } = fields(body, "challengeId", "code");
    const result = await this.identity.verifyEmail(string(challengeId, uuid), string(code, /^\d{6}$/), this.binding(req), randomUUID());
    if (!result || result === "CONTACT_VERIFIED") throw unauthorized();
    if (result === "RECOVERY_PROOF") return { next: result };
    if (result === "SIGN_IN") {
      clear(res);
      return { next: result };
    }
    set(res, cookieHeader(proofCookie));
    finish(res, result);
    return { next: "ACCOUNT" };
  }

  @Post("mfa/enrollment/verify-contact")
  async verifyContact(@Body() body: unknown, @Req() req: ContractRequest, @Res() res: ServerResponse) {
    const { session } = await this.passkeySession(req);
    await this.limit(req, "enroll-contact", 15);
    if (body && typeof body === "object" && "action" in body && body.action === "START") {
      fields(body, "action");
      const result = await this.identity.startEmail("VERIFY_ENROLLMENT_CONTACT", undefined, this.binding(req, res), session);
      res.statusCode = 202;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
      return;
    }
    const { action, challengeId, code } = fields(body, "action", "challengeId", "code");
    if (action !== "VERIFY") throw new BadRequestException();
    if (await this.identity.verifyEmail(string(challengeId, uuid), string(code, /^\d{6}$/),
      this.binding(req), randomUUID(), session) !== "CONTACT_VERIFIED") throw unauthorized();
    res.statusCode = 204;
    res.end();
  }

  @Post("mfa/enrollment/options")
  @HttpCode(200)
  async enrollmentOptions(@Body() body: unknown, @Req() req: ContractRequest) {
    const { session, token } = await this.passkeySession(req);
    await this.limit(req, "enroll-options", 15);
    const { kind } = fields(body, "kind");
    if (kind !== "PRIMARY" && kind !== "BACKUP") throw new BadRequestException();
    return this.identity.passkeyOptions(kind === "PRIMARY" ? "ENROLL_PRIMARY" : "ENROLL_BACKUP", token, session);
  }

  @Post("mfa/enrollment/verify")
  @HttpCode(204)
  async enrollmentVerify(@Body() body: unknown, @Req() req: ContractRequest) {
    const { session, token } = await this.passkeySession(req);
    await this.limit(req, "enroll-verify", 15);
    const { flowId, credential } = fields(body, "flowId", "credential");
    if (await this.identity.passkeyFinish(string(flowId, uuid), "enrollment", credentialInput(credential, true),
      token, randomUUID(), session) !== "COMPLETE") {
      throw unauthorized();
    }
  }

  @Post("mfa/step-up/options")
  @HttpCode(200)
  async stepUpOptions(@Body() body: unknown, @Req() req: ContractRequest) {
    const { session, token } = await this.passkeySession(req);
    fields(body);
    await this.limit(req, "step-up-options", 15);
    return this.identity.passkeyOptions("STEP_UP", token, session);
  }

  @Post("mfa/step-up/verify")
  @HttpCode(204)
  async stepUpVerify(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    const { session, token } = await this.passkeySession(req);
    await this.limit(req, "step-up-verify", 15);
    const { flowId, credential } = fields(body, "flowId", "credential");
    const result = await this.identity.passkeyFinish(string(flowId, uuid), "step-up", credentialInput(credential, false),
      token, randomUUID(), session);
    if (!result || result === "COMPLETE") throw unauthorized();
    finish(res, result);
  }

  @Post("recovery/options")
  @HttpCode(200)
  async recoverOptions(@Body() body: unknown, @Req() req: ContractRequest) {
    this.requireSynthetic();
    this.write(req);
    fields(body);
    await this.limit(req, "recover-options", 10);
    return this.identity.passkeyOptions("RECOVER_BACKUP", this.binding(req));
  }

  @Post("recovery/verify")
  @HttpCode(204)
  async recoverVerify(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.requireSynthetic();
    this.write(req);
    await this.limit(req, "recover-verify", 10);
    const { flowId, credential } = fields(body, "flowId", "credential");
    if (await this.identity.passkeyFinish(string(flowId, uuid), "recovery", credentialInput(credential, false),
      this.binding(req), randomUUID()) !== "COMPLETE") {
      throw unauthorized();
    }
    clear(res);
  }

  @Get("session")
  async sessionView(@Req() req: ContractRequest) {
    this.boundary(req);
    const providedOrigin = header(req, "origin");
    if (providedOrigin && providedOrigin !== this.identity.options.origin) throw new ForbiddenException();
    const active = await this.identity.fromAccess(cookie(req, sessionCookieName));
    if (active) {
      return {
        state: "ACTIVE", userId: active.session.user_id, assurance: this.identity.elevated(active.session) ? "ELEVATED" : "STANDARD",
        accessExpiresAt: new Date(active.claims.exp * 1000).toISOString(),
        csrfToken: this.identity.csrf(active.session.id, active.session.generation),
      };
    }
    const refresh = cookie(req, refreshCookie);
    const csrfToken = refresh && opaque.test(refresh) && await this.identity.refreshBootstrap(refresh);
    if (!csrfToken) throw unauthorized();
    return { state: "REFRESH_REQUIRED", csrfToken };
  }

  @Post("refresh")
  @HttpCode(204)
  async refresh(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.write(req);
    fields(body);
    await this.limit(req, "refresh", 150);
    const token = cookie(req, refreshCookie);
    const response = token && opaque.test(token) && await this.identity.refresh(token, header(req, "x-csrf-token"), randomUUID());
    if (!response) throw unauthorized();
    finish(res, response);
  }

  @Post("logout")
  @HttpCode(204)
  async logout(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.write(req);
    fields(body);
    const access = cookie(req, sessionCookieName);
    const refresh = cookie(req, refreshCookie);
    const current = await this.identity.fromAccess(access);
    if (current) {
      this.identity.requireCsrf(current.session.id, current.session.generation, header(req, "x-csrf-token"));
      await this.identity.logout(current.session.id, current.session.user_id, false, randomUUID());
    } else if (refresh && opaque.test(refresh)) {
      await this.identity.logoutRefresh(refresh, header(req, "x-csrf-token"), randomUUID());
    }
    clear(res);
  }

  @Post("logout-all")
  @HttpCode(204)
  async logoutAll(@Body() body: unknown, @Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse) {
    this.requireSynthetic();
    this.write(req);
    fields(body);
    const { session } = await this.session(req);
    if (!this.identity.elevated(session)) throw new ForbiddenException();
    await this.identity.logout(session.id, session.user_id, true, randomUUID());
    clear(res);
  }
}
