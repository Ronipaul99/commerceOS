import { randomInt, randomUUID } from "node:crypto";
import { BadRequestException, ForbiddenException, HttpException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { withDeadline } from "../security/policy.js";
import { accessToken, digest, equal, mac, randomProof, readAccess, seal, unseal } from "./crypto.js";
import { createPasswordVerifier, matchesPassword } from "./password.js";
import type { EmailPurpose, Flow, GoogleIdentity, Identity, OwnerIdentityOptions, Passkey, PasskeyPurpose, PasswordPurpose, Session, Sql, User } from "./types.js";

const seconds = 1_000;
const lifetime = 300 * seconds;
const idle = 900 * seconds;
const absolute = 28_800 * seconds;
const single = <T>(result: { rows: T[] }) => result.rows[0];
const denied = () => new UnauthorizedException();
type KnownEmail = { id: string; user_id: string; sealed_address: Buffer };
type Refresh = { session_id: string; generation: number; used_at: Date | null; expires_at: Date };
type Provisioned = { session: Session; refresh: string; access: string };
type AuditEvent = "REGISTER" | "LOGIN" | "REFRESH_REUSE" | "LOGOUT" | "LOGOUT_ALL" | "RECOVER" | "ENROLL_PASSKEY" | "STEP_UP" | "PASSWORD_LINK";
type PasswordLinkContact = KnownEmail & { address_digest: Buffer; google_subject: string };
type EntryMethod = "GOOGLE" | "EMAIL_OTP" | "EMAIL_PASSWORD";
const issuers: Record<EntryMethod, string> = { GOOGLE: "google", EMAIL_OTP: "email", EMAIL_PASSWORD: "email-password" };
const passkeyHandle = (userId: string) => Buffer.from(userId.replaceAll("-", ""), "hex").toString("base64url");

export function emailAddress(input: string): string {
  const match = /^([A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64})@([A-Za-z0-9.-]{3,253})$/.exec(input.trim());
  if (!match || input.length > 254 || !match[2]!.includes(".") || match[1]!.startsWith(".")
      || match[1]!.endsWith(".") || match[1]!.includes("..")
      || match[2]!.split(".").some(label => !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))) {
    throw new BadRequestException();
  }
  return match[1] + "@" + match[2]!.toLowerCase();
}

export class OwnerIdentity {
  readonly issuer: string;
  readonly audience: string;
  readonly rpId: string;
  readonly stageGoogleOnly: boolean;
  constructor(readonly options: OwnerIdentityOptions, profile: "synthetic" | "stage-google" = "synthetic") {
    const url = new URL(options.origin);
    this.stageGoogleOnly = profile === "stage-google";
    const allowed = this.stageGoogleOnly
      ? process.env.NODE_ENV === "production" && process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1"
        && options.origin === "https://dev.amibey.com" && options.google.origin === "https://accounts.google.com"
      : process.env.NODE_ENV === "test";
    if (!allowed) throw new Error(this.stageGoogleOnly ? "Staging identity is disabled" : "Synthetic identity requires the isolated test composition");
    if (options.localPasswordEnabled && (this.stageGoogleOnly || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
      throw new Error("Local password authentication requires the loopback test composition");
    }
    if (url.protocol !== "https:" || url.origin !== options.origin
        || options.google.origin === options.origin || new URL(options.google.origin).protocol !== "https:"
        || Object.values(options.keys).some(key => key.length !== 32)
        || new Set(Object.values(options.keys).map(key => key.toString("hex"))).size !== 5) {
      throw new Error("Invalid owner identity configuration");
    }
    this.audience = this.stageGoogleOnly ? "businessos-owner-stage-google" : "businessos-owner-synthetic";
    this.issuer = options.origin + "/identity";
    this.rpId = url.hostname;
  }

  now() { return this.options.clock?.() ?? new Date(); }
  get db() { return this.options.database; }
  get keys() { return this.options.keys; }
  get stagePasswordEnabled() { return this.stageGoogleOnly && this.options.stagePasswordEnabled === true; }
  get localPasswordEnabled() { return !this.stageGoogleOnly && this.options.localPasswordEnabled === true; }
  get googleRedirectEnabled() {
    return this.stageGoogleOnly || (this.localPasswordEnabled && this.options.google.origin === "https://accounts.google.com");
  }
  get passwordEnabled() { return this.stagePasswordEnabled || this.localPasswordEnabled; }
  get stagePasswordLinkEnabled() { return this.stagePasswordEnabled && this.options.stagePasswordLinkEnabled === true; }
  get stageRolePilot() { return this.stageGoogleOnly && this.stagePasswordEnabled ? this.options.stageRolePilot : undefined; }

  async stageRoleOwner(userId: string, tx: Sql = this.db) {
    return (await this.stageRolePilot?.access(tx, userId))?.kind === "OWNER";
  }

  private emailDigest(email: string) { return mac(this.keys.lookup, email); }
  staffRecipientDigest(address: string) { return this.emailDigest(emailAddress(address)); }

  async matchesStaffRecipient(tx: Sql, userId: string, expected: Buffer) {
    const contact = single(await tx.query<{ address_digest: Buffer }>(
      "SELECT address_digest FROM user_verified_emails WHERE user_id=$1 FOR SHARE", [userId]));
    return !!contact && equal(contact.address_digest, expected);
  }
  async onboardingContact(tx: Sql, userId: string) {
    const row = single(await tx.query<Pick<KnownEmail, "id" | "sealed_address">>(
      "SELECT id,sealed_address FROM user_verified_emails WHERE user_id=$1 FOR SHARE", [userId]));
    if (!row) return null;
    const address = unseal<string>(this.keys.sealing, "verified-email", row.sealed_address);
    const [local, domain] = address.split("@");
    return { version: row.id, masked: local![0] + "***@" + domain };
  }
  async limit(key: string, limit: number, window: number) {
    return this.options.throttle(mac(this.keys.lookup, "limit", key).toString("hex"), limit, window);
  }
  private async audit(tx: Sql, event: AuditEvent, user: string, session: string | null, request: string) {
    await tx.query("INSERT INTO identity_audit(id,user_id,session_id,event,request_id) VALUES ($1,$2,$3,$4,$5)",
      [randomUUID(), user, session, event, request]);
  }

  async startGoogle(intent: "REGISTER" | "LOGIN", binding: string) {
    return this.createGoogleFlow(this.db, intent, binding);
  }

  private async createGoogleFlow(tx: Sql, intent: "REGISTER" | "LOGIN" | "LINK_PASSWORD", binding: string, session?: Session) {
    const state = randomProof(), nonce = randomProof(), verifier = randomProof();
    const url = new URL(this.options.google.start({ state, nonce, challenge: digest(verifier).toString("base64url") }));
    if (url.origin !== this.options.google.origin || url.username || url.password) throw new ServiceUnavailableException();
    const now = this.now();
    await tx.query(
      "INSERT INTO identity_flows(id,method,purpose,binding_digest,proof_digest,sealed_context,created_at,expires_at,user_id,session_id,security_version) "
      + "VALUES ($1,'GOOGLE',$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [randomUUID(), intent, digest(binding), digest(state), seal(this.keys.sealing, "google-flow", { nonce, verifier }),
        now, new Date(+now + lifetime), session?.user_id ?? null, session?.id ?? null, session?.security_version ?? null],
    );
    return url.href;
  }

  private async claimGoogleFlow(state: string, binding: string, purposes: readonly string[]) {
    return single(await this.db.query<Flow>(
      "UPDATE identity_flows SET status='EXCHANGING' WHERE method='GOOGLE' AND proof_digest=$1 AND binding_digest=$2 "
      + "AND status='PENDING' AND expires_at>$3 AND purpose=ANY($4::text[]) RETURNING *", [digest(state), digest(binding), this.now(), purposes],
    ));
  }

  private async exchangeGoogle(flow: Flow, state: string, code: string | undefined) {
    let result: GoogleIdentity | undefined;
    if (code) {
      const context = unseal<{ nonce: string; verifier: string }>(this.keys.sealing, "google-flow", flow.sealed_context!);
      try {
        result = await withDeadline(this.googleRedirectEnabled ? 3500 : 2000,
          signal => this.options.google.exchange({ code, state, ...context }, signal));
      } catch { /* Provider failure cannot authorize a session. */ }
    }
    return result;
  }

  private async consumeGoogleFlow(tx: Sql, id: string) {
    return single(await tx.query<Flow>(
      "UPDATE identity_flows SET status='COMPLETED',consumed_at=$2,sealed_context=NULL "
      + "WHERE id=$1 AND method='GOOGLE' AND status='EXCHANGING' AND expires_at>$2 RETURNING *", [id, this.now()],
    ));
  }

  async finishGoogle(state: string, binding: string, code: string | undefined, continuation: string, request: string) {
    const flow = await this.claimGoogleFlow(state, binding, ["REGISTER", "LOGIN"]);
    if (!flow) return;
    const result = await this.exchangeGoogle(flow, state, code);
    return this.db.transaction(async (tx) => {
      const accepted = await this.consumeGoogleFlow(tx, flow.id);
      if (!accepted || !result || !/^[\x21-\x7e]{1,255}$/.test(result.subject)
          || (this.googleRedirectEnabled && !result.authoritativeEmail)) return;
      if (!this.googleRedirectEnabled && flow.purpose === "LOGIN") {
        const identity = await this.lookupIdentity(tx, "GOOGLE", result.subject);
        return identity && this.signIn(tx, identity, flow, request);
      }
      const address = emailAddress(result.email);
      if (this.googleRedirectEnabled) {
        const linked = await this.lookupIdentity(tx, "GOOGLE", result.subject);
        if (linked) return this.signIn(tx, linked, flow, request);
        if (flow.purpose === "REGISTER") {
          const registered = await this.register(tx, "GOOGLE", result.subject, address, request);
          if (registered) return registered;
          const concurrentlyLinked = await this.lookupIdentity(tx, "GOOGLE", result.subject);
          if (concurrentlyLinked) return this.signIn(tx, concurrentlyLinked, flow, request);
        }
        const contact = single(await tx.query<KnownEmail>(
          "SELECT id,user_id FROM user_verified_emails WHERE address_digest=$1", [this.emailDigest(address)],
        ));
        if (!contact) return flow.purpose === "LOGIN" ? "SIGN_UP" as const : undefined;
        if (this.stagePasswordEnabled) {
          const passwordIdentity = await this.lookupIdentity(tx, "EMAIL_PASSWORD", contact.id);
          if (passwordIdentity?.user_id === contact.user_id) return { existingEmail: address };
        }
        return;
      }
      if (result.authoritativeEmail) return this.register(tx, "GOOGLE", result.subject, address, request);
      await tx.query("UPDATE identity_flows SET binding_digest=$2,sealed_context=$3 WHERE id=$1",
        [flow.id, digest(continuation), seal(this.keys.sealing, "google-contact", { subject: result.subject, address })]);
      return "CONFIRM_EMAIL" as const;
    });
  }

  private async passwordLinkContact(tx: Sql, session: Session) {
    if (!this.stagePasswordLinkEnabled || this.elevated(session)) return;
    return single(await tx.query<PasswordLinkContact>(
      "SELECT e.*, i.provider_subject AS google_subject FROM user_verified_emails e JOIN users u ON u.id=e.user_id "
      + "JOIN user_identities i ON i.user_id=u.id AND i.id=$2 AND i.method='GOOGLE' AND i.issuer_key='google' "
      + "WHERE u.id=$1 AND u.status='ACTIVE' AND u.mfa_enrolled_at IS NULL AND u.security_version=$3 "
      + "AND NOT EXISTS (SELECT 1 FROM user_identities other WHERE other.user_id=u.id AND other.method<>'GOOGLE')",
      [session.user_id, session.identity_id, session.security_version],
    ));
  }

  private async passwordLinkProof(tx: Sql, session: Session, binding: string, lock = false) {
    return single(await tx.query<Flow>(
      "SELECT * FROM identity_flows WHERE binding_digest=$1 AND purpose='PASSWORD_LINK' AND method='EMAIL_OTP' "
      + "AND session_id=$2 AND user_id=$3 AND security_version=$4 AND status='PENDING' AND attempts_left>0 AND expires_at>$5"
      + (lock ? " FOR UPDATE" : ""), [digest(binding), session.id, session.user_id, session.security_version, this.now()],
    ));
  }

  async passwordLinkStatus(session: Session, binding?: string) {
    if (!await this.passwordLinkContact(this.db, session)) return "UNAVAILABLE";
    return binding && await this.passwordLinkProof(this.db, session, binding) ? "VERIFY_EMAIL" : "AVAILABLE";
  }

  async startPasswordLink(session: Session, binding: string) {
    if (!this.stagePasswordLinkEnabled) return;
    return this.db.transaction(async tx => {
      const current = await this.lockSession(tx, session.id);
      if (current?.generation !== session.generation || !await this.passwordLinkContact(tx, current)) return;
      return this.createGoogleFlow(tx, "LINK_PASSWORD", binding, current);
    });
  }

  async finishGooglePasswordLink(state: string, binding: string, code: string | undefined, continuation: string) {
    if (!this.stagePasswordLinkEnabled) return;
    const flow = await this.claimGoogleFlow(state, binding, ["LINK_PASSWORD"]);
    if (!flow) return;
    const google = await this.exchangeGoogle(flow, state, code);
    const session = flow.session_id ? await this.active(flow.session_id) : undefined;
    const contact = session && await this.passwordLinkContact(this.db, session);
    const allowed = google?.authoritativeEmail && contact && contact.google_subject === google.subject && session?.security_version === flow.security_version
      && await this.allowEmailSend(contact.address_digest, true);

    return this.db.transaction(async tx => {
      const accepted = await this.consumeGoogleFlow(tx, flow.id);
      if (!allowed || !accepted || !session || !contact) return false;
      const current = await this.lockSession(tx, session.id);
      const eligible = current && await this.passwordLinkContact(tx, current);
      if (current?.security_version !== flow.security_version || !eligible || !equal(contact.address_digest, eligible.address_digest)) return false;
      const now = this.now(), id = randomUUID();
      const otp = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const expiresAt = new Date(+now + lifetime);
      const address = unseal<string>(this.keys.sealing, "verified-email", eligible.sealed_address);
      await tx.query("UPDATE identity_flows SET status='ABANDONED' WHERE session_id=$1 AND purpose='PASSWORD_LINK' AND status='PENDING'", [session.id]);
      await tx.query(
        "INSERT INTO identity_flows(id,method,purpose,binding_digest,proof_digest,address_digest,attempts_left,"
        + "user_id,session_id,security_version,parent_flow_id,created_at,expires_at) "
        + "VALUES ($1,'EMAIL_OTP','PASSWORD_LINK',$2,$3,$4,5,$5,$6,$7,$8,$9,$10)",
        [id, digest(continuation), mac(this.keys.otp, id, "PASSWORD_LINK", otp), eligible.address_digest,
          eligible.user_id, session.id, session.security_version, flow.id, now, expiresAt],
      );
      await tx.query("INSERT INTO identity_email_deliveries(id,flow_id,payload,next_attempt_at,expires_at) VALUES ($1,$2,$3,$4,$5)",
        [randomUUID(), id, seal(this.keys.sealing, "email-delivery", { address, code: otp }), now, expiresAt]);
      return true;
    });
  }

  async finishPasswordLink(session: Session, binding: string, code: string, password: string, request: string) {
    if (!this.stagePasswordLinkEnabled || !await this.passwordLinkProof(this.db, session, binding)) return false;
    const verifier = await createPasswordVerifier(password);
    return this.db.transaction(async tx => {
      const current = await this.lockSession(tx, session.id);
      if (current?.generation !== session.generation) return false;
      const contact = await this.passwordLinkContact(tx, current);
      const flow = await this.passwordLinkProof(tx, current, binding, true);
      if (!contact || !flow?.address_digest || !equal(flow.address_digest, contact.address_digest)) return false;
      if (!equal(flow.proof_digest, mac(this.keys.otp, flow.id, "PASSWORD_LINK", code))) {
        await tx.query("UPDATE identity_flows SET attempts_left=attempts_left-1 WHERE id=$1", [flow.id]);
        return false;
      }
      const id = randomUUID();
      await tx.query("INSERT INTO user_identities(id,user_id,method,issuer_key,provider_subject) VALUES ($1,$2,'EMAIL_PASSWORD','email-password',$3)",
        [id, current.user_id, contact.id]);
      await tx.query("INSERT INTO owner_password_credentials(identity_id,verifier) VALUES ($1,$2)", [id, verifier]);
      await tx.query("UPDATE identity_flows SET status='COMPLETED',consumed_at=$2 WHERE id=$1", [flow.id, this.now()]);
      await this.revokeUser(tx, current.user_id, "PASSWORD_LINK");
      await this.audit(tx, "PASSWORD_LINK", current.user_id, current.id, request);
      return true;
    });
  }

  private async allowEmailSend(key: Buffer, passwordFlow: boolean) {
    return await this.limit("email-send:" + key.toString("hex"), 1, 60)
      && (!passwordFlow || await this.limit("password-email-stage-daily", 20, 86400));
  }

  async startEmail(purpose: EmailPurpose, address: string | undefined, binding: string, session?: Session) {
    const id = randomUUID();
    const now = this.now();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    let parent: Flow | undefined;
    if (purpose === "VERIFY_ENROLLMENT_CONTACT" && session) {
      if (this.stageGoogleOnly && !await this.stageRoleOwner(session.user_id)) throw denied();
      const verified = single(await this.db.query<KnownEmail>("SELECT * FROM user_verified_emails WHERE user_id=$1", [session.user_id]));
      if (!verified) throw denied();
      address = unseal<string>(this.keys.sealing, "verified-email", verified.sealed_address);
    }
    if (purpose === "CONFIRM_GOOGLE_EMAIL") {
      parent = single(await this.db.query<Flow>(
        "SELECT * FROM identity_flows WHERE method='GOOGLE' AND binding_digest=$1 AND status='COMPLETED' "
        + "AND expires_at>$2 AND sealed_context IS NOT NULL", [digest(binding), now],
      ));
      if (!parent?.sealed_context) throw denied();
      address = unseal<{ address: string }>(this.keys.sealing, "google-contact", parent.sealed_context).address;
    }
    if (!address) throw new BadRequestException();
    const canonical = emailAddress(address);
    const key = this.emailDigest(canonical);
    const passwordFlow = purpose === "PASSWORD_REGISTER" || purpose === "PASSWORD_RESET";
    const deliveryAllowed = (!passwordFlow || await this.passwordDeliveryAllowed(purpose, key))
      && await this.allowEmailSend(key, passwordFlow || this.stageGoogleOnly && purpose === "VERIFY_ENROLLMENT_CONTACT");
    await this.db.transaction(async (tx) => {
      const pending = deliveryAllowed ? "PENDING" : "ABANDONED";
      if (deliveryAllowed) {
        await tx.query("UPDATE identity_flows SET status='ABANDONED',sealed_context=NULL "
          + "WHERE method='EMAIL_OTP' AND purpose=$1 AND binding_digest=$2 AND address_digest=$3 AND status IN ('PENDING','EXCHANGING')",
        [purpose, digest(binding), key]);
      }
      await tx.query(
        "INSERT INTO identity_flows(id,method,purpose,binding_digest,proof_digest,address_digest,sealed_context,attempts_left,"
        + "status,user_id,session_id,security_version,parent_flow_id,created_at,expires_at) "
        + "VALUES ($1,'EMAIL_OTP',$2,$3,$4,$5,$6,5,$7,$8,$9,$10,$11,$12,$13)",
        [id, purpose, digest(binding), mac(this.keys.otp, id, purpose, code), key,
          deliveryAllowed ? seal(this.keys.sealing, "email-flow", canonical) : null, pending,
          session?.user_id ?? null, session?.id ?? null, session?.security_version ?? null, parent?.id ?? null,
          now, new Date(+now + lifetime)],
      );
      if (deliveryAllowed) {
        await tx.query("INSERT INTO identity_email_deliveries(id,flow_id,payload,next_attempt_at,expires_at) VALUES ($1,$2,$3,$4,$5)",
          [randomUUID(), id, seal(this.keys.sealing, "email-delivery", { address: canonical, code }), now, new Date(+now + lifetime)]);
      }
    });
    return { challengeId: id, next: "ENTER_CODE" as const };
  }

  async verifyEmail(id: string, code: string, binding: string, request: string, session?: Session) {
    return this.db.transaction(async (tx) => {
      const now = this.now();
      const flow = single(await tx.query<Flow>(
        "SELECT * FROM identity_flows WHERE id=$1 AND method='EMAIL_OTP' AND binding_digest=$2 "
        + "AND status='PENDING' AND attempts_left>0 AND expires_at>$3 FOR UPDATE", [id, digest(binding), now],
      ));
      if (this.localPasswordEnabled && (flow?.purpose === "REGISTER" || flow?.purpose === "LOGIN")) return;
      if (!flow?.sealed_context || !flow.address_digest || flow.purpose === "PASSWORD_REGISTER" || flow.purpose === "PASSWORD_RESET" || flow.purpose === "PASSWORD_LINK"
          || flow.session_id !== (session?.id ?? null)
          || flow.security_version !== (session?.security_version ?? null)) return;
      const matched = equal(flow.proof_digest, mac(this.keys.otp, id, flow.purpose, code));
      if (!matched) {
        await tx.query("UPDATE identity_flows SET attempts_left=attempts_left-1 WHERE id=$1", [id]);
        return;
      }
      if (flow.purpose === "VERIFY_ENROLLMENT_CONTACT") {
        const current = session && await this.lockSession(tx, session.id);
        if (!current || current.generation !== session?.generation) return;
        if (this.stageGoogleOnly && !await this.stageRoleOwner(current.user_id, tx)) return;
      }
      await tx.query("UPDATE identity_flows SET status='COMPLETED',consumed_at=$2,sealed_context=NULL WHERE id=$1", [id, now]);
      if (flow.purpose === "VERIFY_ENROLLMENT_CONTACT") return "CONTACT_VERIFIED" as const;
      const address = unseal<string>(this.keys.sealing, "email-flow", flow.sealed_context);
      if (flow.purpose === "REGISTER") return this.register(tx, "EMAIL_OTP", undefined, address, request);
      if (flow.purpose === "CONFIRM_GOOGLE_EMAIL") {
        const parent = single(await tx.query<Flow>("SELECT * FROM identity_flows WHERE id=$1 "
          + "AND method='GOOGLE' AND sealed_context IS NOT NULL AND expires_at>$2 FOR UPDATE",
        [flow.parent_flow_id, now]));
        if (!parent?.sealed_context) return;
        const continuation = unseal<{ subject: string; address: string }>(
          this.keys.sealing, "google-contact", parent.sealed_context);
        if (continuation.address !== address) return;
        await tx.query("UPDATE identity_flows SET sealed_context=NULL WHERE id=$1", [parent.id]);
        return this.register(tx, "GOOGLE", continuation.subject, address, request);
      }
      const contact = single(await tx.query<KnownEmail>("SELECT * FROM user_verified_emails WHERE address_digest=$1", [flow.address_digest]));
      if (!contact) return;
      if (flow.purpose === "LOGIN") {
        const identity = await this.lookupIdentity(tx, "EMAIL_OTP", contact.id);
        return identity && this.signIn(tx, identity, flow, request);
      }
      const user = await this.lockUser(tx, contact.user_id);
      if (!user || user.status === "SUSPENDED" || user.security_changed_at > flow.created_at) return;
      if (!user.mfa_enrolled_at) {
        await this.recover(tx, user, request);
        return "SIGN_IN" as const;
      }
      await tx.query("UPDATE identity_flows SET user_id=$2,security_version=$3 WHERE id=$1",
        [id, user.id, user.security_version]);
      return "RECOVERY_PROOF" as const;
    });
  }

  private async passwordDeliveryAllowed(purpose: PasswordPurpose, key: Buffer) {
    if (!this.passwordEnabled) return false;
    if (purpose === "PASSWORD_REGISTER") {
      return !single(await this.db.query("SELECT id FROM user_verified_emails WHERE address_digest=$1", [key]));
    }
    return Boolean(single(await this.db.query(
      "SELECT e.id FROM user_verified_emails e JOIN users u ON u.id=e.user_id "
      + "JOIN user_identities i ON i.user_id=u.id AND i.issuer_key='email-password' AND i.provider_subject=e.id::text "
      + "JOIN owner_password_credentials c ON c.identity_id=i.id "
      + "WHERE e.address_digest=$1 AND u.status='ACTIVE' AND u.mfa_enrolled_at IS NULL", [key],
    )));
  }

  private async checkPasswordCode(tx: Sql, id: string, binding: string, code: string, signupOnly: boolean) {
    const flow = single(await tx.query<Flow>("SELECT * FROM identity_flows WHERE id=$1 AND binding_digest=$2 "
      + "AND method='EMAIL_OTP' AND purpose IN ('PASSWORD_REGISTER','PASSWORD_RESET') "
      + "AND status='PENDING' AND attempts_left>0 AND expires_at>$3 FOR UPDATE", [id, digest(binding), this.now()]));
    if (!flow?.sealed_context || !flow.address_digest || (signupOnly && flow.purpose !== "PASSWORD_REGISTER")) return;
    if (!equal(flow.proof_digest, mac(this.keys.otp, id, flow.purpose, code))) {
      await tx.query("UPDATE identity_flows SET attempts_left=attempts_left-1 WHERE id=$1", [id]);
      return;
    }
    return flow;
  }

  async verifyPasswordSignup(id: string, code: string, binding: string) {
    if (!this.passwordEnabled) return;
    return this.db.transaction(async tx => {
      const flow = await this.checkPasswordCode(tx, id, binding, code, true);
      if (!flow) return;
      const proof = randomProof();
      // Replace the OTP under the same lock used by legacy finish. Neither route can reuse it.
      await tx.query("UPDATE identity_flows SET status='EXCHANGING',proof_digest=$2,attempts_left=0,expires_at=$3 WHERE id=$1",
        [id, digest(proof), new Date(+this.now() + lifetime)]);
      return proof;
    });
  }

  async completePasswordSignup(id: string, proof: string, binding: string, password: string, request: string) {
    if (!this.passwordEnabled) return;
    const verifier = await createPasswordVerifier(password);
    return this.db.transaction(async tx => {
      const flow = single(await tx.query<Flow>("SELECT * FROM identity_flows WHERE id=$1 AND binding_digest=$2 "
        + "AND method='EMAIL_OTP' AND purpose='PASSWORD_REGISTER' AND status='EXCHANGING' "
        + "AND proof_digest=$3 AND expires_at>$4 FOR UPDATE", [id, digest(binding), digest(proof), this.now()]));
      if (!flow?.sealed_context) return;
      return this.registerPassword(tx, flow, verifier, request);
    });
  }

  private async registerPassword(tx: Sql, flow: Flow, verifier: Buffer, request: string) {
    const email = unseal<string>(this.keys.sealing, "email-flow", flow.sealed_context!);
    await tx.query("UPDATE identity_flows SET status='COMPLETED',consumed_at=$2,sealed_context=NULL WHERE id=$1",
      [flow.id, this.now()]);
    const result = await this.register(tx, "EMAIL_PASSWORD", undefined, email, request);
    if (!result) return;
    await tx.query("INSERT INTO owner_password_credentials(identity_id,verifier) VALUES ($1,$2)",
      [result.session.identity_id, verifier]);
    return result;
  }

  async finishPassword(id: string, code: string, binding: string, password: string, request: string) {
    if (!this.passwordEnabled) return;
    const verifier = await createPasswordVerifier(password);
    return this.db.transaction(async tx => {
      const flow = await this.checkPasswordCode(tx, id, binding, code, false);
      if (!flow) return;
      if (flow.purpose === "PASSWORD_REGISTER") return this.registerPassword(tx, flow, verifier, request);
      await tx.query("UPDATE identity_flows SET status='COMPLETED',consumed_at=$2,sealed_context=NULL WHERE id=$1", [id, this.now()]);
      const contact = single(await tx.query<KnownEmail>("SELECT id,user_id FROM user_verified_emails WHERE address_digest=$1", [flow.address_digest]));
      if (!contact) return;
      const identity = await this.lookupIdentity(tx, "EMAIL_PASSWORD", contact.id);
      const user = identity?.user_id === contact.user_id ? await this.lockUser(tx, contact.user_id) : undefined;
      if (!identity || !user || user.status !== "ACTIVE" || user.mfa_enrolled_at || user.security_changed_at > flow.created_at) return;
      const updated = await tx.query("UPDATE owner_password_credentials SET verifier=$2 WHERE identity_id=$1 RETURNING identity_id",
        [identity.id, verifier]);
      if (!updated.rows.length) return;
      await this.revokeUser(tx, user.id, "RECOVERY");
      await this.audit(tx, "RECOVER", user.id, null, request);
      return "SIGN_IN" as const;
    });
  }

  async loginPassword(input: string, password: string, request: string) {
    const email = emailAddress(input).toLowerCase();
    if (!await this.limit("password-login:" + email, 5, 60)) throw new HttpException("Too many requests", 429);
    const contact = this.passwordEnabled && single(await this.db.query<KnownEmail>(
      "SELECT id,user_id FROM user_verified_emails WHERE address_digest=$1", [this.emailDigest(email)]));
    const identity = contact && await this.lookupIdentity(this.db, "EMAIL_PASSWORD", contact.id);
    const read = async (tx: Sql, id: string) => single(await tx.query<{ verifier: Buffer }>(
      "SELECT verifier FROM owner_password_credentials WHERE identity_id=$1", [id]))?.verifier;
    const verifier = identity ? await read(this.db, identity.id) : undefined;
    if (!await matchesPassword(password, verifier) || !identity || !contact || identity.user_id !== contact.user_id || !verifier) return;
    return this.db.transaction(async tx => {
      const user = await this.lockUser(tx, identity.user_id);
      const current = await read(tx, identity.id);
      if (!user || user.status !== "ACTIVE" || !current || !equal(current, verifier)) return;
      return this.openSession(tx, identity, user.security_version, "LOGIN", request);
    });
  }

  private async lookupIdentity(tx: Sql, method: EntryMethod, subject: string) {
    return single(await tx.query<Identity>(
      "SELECT id,user_id FROM user_identities WHERE issuer_key=$1 AND provider_subject=$2",
      [issuers[method], subject],
    ));
  }

  private async lockUser(tx: Sql, userId: string) {
    return single(await tx.query<User>("SELECT * FROM users WHERE id=$1 FOR UPDATE", [userId]));
  }

  private async register(tx: Sql, method: EntryMethod, subject: string | undefined, address: string, request: string) {
    const lookup = this.emailDigest(address);
    // Serialize account creation for either unique authority without trial inserts or partial users.
    for (const lock of [lookup.toString("hex"), ...(subject ? ["google:" + subject] : [])].sort()) {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [lock]);
    }
    if (single(await tx.query("SELECT id FROM user_verified_emails WHERE address_digest=$1", [lookup]))
        || (subject && await this.lookupIdentity(tx, "GOOGLE", subject))) return;
    const userId = randomUUID(), contact = randomUUID(), identityId = randomUUID();
    const now = this.now();
    await tx.query("INSERT INTO users(id,status,security_changed_at) VALUES ($1,'ACTIVE',$2)", [userId, now]);
    await tx.query("INSERT INTO user_verified_emails(id,user_id,address_digest,sealed_address) VALUES ($1,$2,$3,$4)",
      [contact, userId, lookup, seal(this.keys.sealing, "verified-email", address)]);
    await tx.query("INSERT INTO user_identities(id,user_id,method,issuer_key,provider_subject) VALUES ($1,$2,$3,$4,$5)",
      [identityId, userId, method, issuers[method], subject ?? contact]);
    return this.openSession(tx, { id: identityId, user_id: userId }, "1", "REGISTER", request);
  }

  private async signIn(tx: Sql, identity: Identity, flow: Flow, request: string) {
    const user = await this.lockUser(tx, identity.user_id);
    if (!user || user.status !== "ACTIVE" || user.security_changed_at > flow.created_at) return;
    return this.openSession(tx, identity, user.security_version, "LOGIN", request);
  }

  private async openSession(tx: Sql, identity: Identity, version: string, event: "REGISTER" | "LOGIN", request: string) {
    const now = this.now();
    const session = single(await tx.query<Session>(
      "INSERT INTO sessions(id,user_id,identity_id,security_version,authenticated_at,idle_expires_at,absolute_expires_at) "
      + "VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [randomUUID(), identity.user_id, identity.id, version, now, new Date(+now + idle), new Date(+now + absolute)],
    ))!;
    await this.audit(tx, event, session.user_id, session.id, request);
    return this.issue(tx, session);
  }

  private async issue(tx: Sql, session: Session): Promise<Provisioned> {
    const refresh = randomProof();
    const iat = Math.floor(+this.now() / seconds);
    await tx.query("INSERT INTO session_refresh_credentials(session_id,generation,credential_digest,expires_at) VALUES ($1,$2,$3,$4)",
      [session.id, session.generation, digest(refresh), session.idle_expires_at]);
    return { session, refresh, access: accessToken(this.keys.jwt, {
      iss: this.issuer, aud: this.audience, sub: session.user_id, sid: session.id, gen: session.generation, iat, exp: iat + 300,
    }) };
  }

  csrf(sessionId: string, generation: number) {
    return mac(this.keys.csrf, sessionId, String(generation)).toString("base64url");
  }
  requireCsrf(sessionId: string, generation: number, proof: string | undefined) {
    if (!proof || !equal(Buffer.from(proof), Buffer.from(this.csrf(sessionId, generation)))) throw new ForbiddenException();
  }
  elevated(session: Session) { return session.elevated_until !== null && session.elevated_until > this.now(); }

  async active(session: string, sql: Sql = this.db) {
    return single(await sql.query<Session>(
      "SELECT s.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 "
      + "AND s.revoked_at IS NULL AND s.idle_expires_at>$2 AND s.absolute_expires_at>$2 "
      + "AND u.status='ACTIVE' AND u.security_version=s.security_version", [session, this.now()],
    ));
  }

  claims(token: string) {
    return readAccess(this.keys.jwt, token, this.issuer, this.audience, Math.floor(+this.now() / seconds));
  }

  async fromAccess(token: string | undefined) {
    const claims = token && this.claims(token);
    if (!claims) return;
    const session = await this.active(claims.sid);
    if (session?.user_id === claims.sub && session.generation === claims.gen) return { session, claims };
  }

  private async findRefresh(tx: Sql, token: string) {
    return single(await tx.query<Refresh>("SELECT * FROM session_refresh_credentials WHERE credential_digest=$1", [digest(token)]));
  }

  async refreshBootstrap(token: string) {
    const proof = await this.findRefresh(this.db, token);
    if (!proof || proof.used_at || proof.expires_at <= this.now()) return;
    const session = await this.active(proof.session_id);
    if (session?.generation === proof.generation) return this.csrf(session.id, proof.generation);
  }

  async refresh(token: string, csrf: string | undefined, request: string) {
    const proof = await this.findRefresh(this.db, token);
    if (!proof) return;
    this.requireCsrf(proof.session_id, proof.generation, csrf);
    return this.db.transaction(async (tx) => {
      const session = await this.lockSession(tx, proof.session_id);
      if (!session) return;
      const current = await this.findRefresh(tx, token);
      if (!current) return;
      if (current.used_at) {
        await this.revokeOne(tx, session, "REFRESH_REUSE", request);
        return;
      }
      const now = this.now();
      if (current.expires_at <= now || current.generation !== session.generation) return;
      return this.rotate(tx, session);
    });
  }

  private async rotate(tx: Sql, session: Session, elevatedUntil = session.elevated_until) {
    const now = this.now();
    await tx.query("UPDATE session_refresh_credentials SET used_at=$3 WHERE session_id=$1 AND generation=$2",
      [session.id, session.generation, now]);
    const next = single(await tx.query<Session>(
      "UPDATE sessions SET generation=generation+1,last_rotated_at=$2,idle_expires_at=$3,elevated_until=$4 WHERE id=$1 RETURNING *",
      [session.id, now, new Date(Math.min(+now + idle, +session.absolute_expires_at)), elevatedUntil],
    ))!;
    return this.issue(tx, next);
  }

  private async lockSession(tx: Sql, id: string) {
    const row = single(await tx.query<{ user_id: string }>("SELECT user_id FROM sessions WHERE id=$1", [id]));
    if (!row || !await this.lockUser(tx, row.user_id)) return;
    return this.active(id, tx);
  }

  async lockVerifiedSession(tx: Sql, userId: string, sessionId: string) {
    const session = await this.lockSession(tx, sessionId);
    if (session?.user_id === userId) return { elevated: this.elevated(session) };
  }

  async logout(id: string, user: string, all: boolean, request: string) {
    await this.db.transaction(async (tx) => {
      const session = await this.lockSession(tx, id);
      if (!session || session.user_id !== user) return;
      if (!all) { await this.revokeOne(tx, session, "LOGOUT", request); return; }
      if (!this.elevated(session)) throw new ForbiddenException();
      await this.revokeUser(tx, session.user_id, "LOGOUT_ALL");
      await this.audit(tx, "LOGOUT_ALL", session.user_id, session.id, request);
    });
  }

  async logoutRefresh(token: string, csrf: string | undefined, request: string) {
    const credential = await this.findRefresh(this.db, token);
    if (!credential || credential.used_at || credential.expires_at <= this.now()) return;
    this.requireCsrf(credential.session_id, credential.generation, csrf);
    const session = await this.active(credential.session_id);
    if (session) await this.logout(session.id, session.user_id, false, request);
  }

  private async revokeOne(tx: Sql, session: Session, reason: "LOGOUT" | "REFRESH_REUSE", request: string) {
    await tx.query("UPDATE sessions SET revoked_at=$2,revocation_reason=$3 WHERE id=$1 AND revoked_at IS NULL",
      [session.id, this.now(), reason]);
    await this.audit(tx, reason, session.user_id, session.id, request);
  }

  private async revokeUser(tx: Sql, userId: string, reason: "LOGOUT_ALL" | "RECOVERY" | "PASSWORD_LINK") {
    const now = this.now();
    await tx.query("UPDATE users SET security_version=security_version+1,security_changed_at=$2,updated_at=$2 WHERE id=$1",
      [userId, now]);
    await tx.query("UPDATE sessions SET revoked_at=$2,revocation_reason=$3 WHERE user_id=$1 AND revoked_at IS NULL",
      [userId, now, reason]);
  }

  private async recover(tx: Sql, user: User, request: string) {
    await this.revokeUser(tx, user.id, "RECOVERY");
    await tx.query("UPDATE users SET status='ACTIVE' WHERE id=$1 AND status='RECOVERY_LOCKED'", [user.id]);
    await this.audit(tx, "RECOVER", user.id, null, request);
  }

  async passkeyOptions(purpose: PasskeyPurpose, binding: string, session?: Session) {
    return this.db.transaction(async (tx) => {
      const now = this.now();
      const current = session && await this.lockSession(tx, session.id);
      if (session && (!current || current.generation !== session.generation)) throw denied();
      const recovery = purpose === "RECOVER_BACKUP"
        ? single(await tx.query<Flow>("SELECT * FROM identity_flows WHERE method='EMAIL_OTP' AND purpose='RECOVER_EMAIL' "
          + "AND binding_digest=$1 AND status='COMPLETED' AND user_id IS NOT NULL AND expires_at>$2 ORDER BY created_at DESC LIMIT 1",
        [digest(binding), now])) : undefined;
      const userId = current?.user_id ?? recovery?.user_id;
      if (this.stageGoogleOnly && (purpose === "ENROLL_BACKUP" || purpose === "RECOVER_BACKUP" ||
          !userId || !await this.stageRoleOwner(userId, tx))) throw denied();
      const user = userId ? await this.lockUser(tx, userId) : undefined;
      if (!user || user.status === "SUSPENDED" || (recovery && recovery.security_version !== user.security_version)) throw denied();
      const passkeys = await this.passkeys(tx, user.id);
      if (purpose === "ENROLL_PRIMARY") {
        const proof = current && single(await tx.query("SELECT id FROM identity_flows WHERE session_id=$1 "
          + "AND purpose='VERIFY_ENROLLMENT_CONTACT' AND status='COMPLETED' AND expires_at>$2 AND security_version=$3",
        [current.id, now, user.security_version]));
        if (user.mfa_enrolled_at || !proof) throw new ForbiddenException();
      }
      if (purpose === "ENROLL_BACKUP" && (!current || !this.elevated(current))) throw new ForbiddenException();
      const options = passkeys.filter(key => purpose !== "RECOVER_BACKUP" || key.kind === "BACKUP")
        .map(key => ({ id: key.credential_id, type: "public-key" as const }));
      const flowId = randomUUID(), challenge = randomProof();
      const enrollment = purpose === "ENROLL_PRIMARY" || purpose === "ENROLL_BACKUP";
      if (!enrollment && !options.length) throw denied();
      await tx.query("INSERT INTO identity_flows(id,method,purpose,binding_digest,proof_digest,sealed_context,"
        + "user_id,session_id,security_version,parent_flow_id,created_at,expires_at) "
        + "VALUES ($1,'WEBAUTHN',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [flowId, purpose, digest(binding), digest(challenge), seal(this.keys.sealing, "webauthn-flow", challenge),
        user.id, current?.id ?? null, user.security_version, recovery?.id ?? null, now, new Date(+now + lifetime)]);
      if (!enrollment) return { flowId, publicKey: {
        challenge, rpId: this.rpId, timeout: lifetime, allowCredentials: options, userVerification: "required" as const,
      } };
      return { flowId, publicKey: {
        challenge, rp: { id: this.rpId, name: "BusinessOS" },
        user: { id: passkeyHandle(user.id), name: user.id, displayName: "BusinessOS owner" },
        pubKeyCredParams: [{ type: "public-key" as const, alg: -7 }], timeout: lifetime,
        excludeCredentials: options, authenticatorSelection: { userVerification: "required" as const },
      } };
    });
  }

  private async passkeys(tx: Sql, userId: string) {
    return (await tx.query<Passkey>(
      "SELECT credential_id,public_key,signature_count,kind FROM user_passkeys WHERE user_id=$1 AND revoked_at IS NULL",
      [userId],
    )).rows;
  }

  async passkeyFinish(id: string, kind: "enrollment" | "step-up" | "recovery", credential: unknown,
    binding: string, request: string, session?: Session) {
    return this.db.transaction(async (tx) => {
      const flow = single(await tx.query<Flow>(
        "SELECT * FROM identity_flows WHERE id=$1 AND method='WEBAUTHN' AND binding_digest=$2 "
        + "AND status='PENDING' AND expires_at>$3 FOR UPDATE", [id, digest(binding), this.now()],
      ));
      if (!flow?.sealed_context || !flow.user_id || flow.session_id !== (session?.id ?? null)) return;
      const enrollment = flow.purpose === "ENROLL_PRIMARY" || flow.purpose === "ENROLL_BACKUP";
      if (kind === "enrollment" ? !enrollment : flow.purpose !== (kind === "step-up" ? "STEP_UP" : "RECOVER_BACKUP")) return;
      if (this.stageGoogleOnly && (flow.purpose === "ENROLL_BACKUP" || kind === "recovery" ||
          !await this.stageRoleOwner(flow.user_id, tx))) return;
      const user = await this.lockUser(tx, flow.user_id);
      const active = session && await this.active(session.id, tx);
      if (!user || user.status === "SUSPENDED" || user.security_version !== flow.security_version
          || (session && (!active || active.generation !== session.generation))) return;
      const challenge = unseal<string>(this.keys.sealing, "webauthn-flow", flow.sealed_context);
      const context = { challenge, origin: this.options.origin, rpId: this.rpId, userHandle: passkeyHandle(user.id) };
      await tx.query("UPDATE identity_flows SET status='COMPLETED',consumed_at=$2,sealed_context=NULL WHERE id=$1",
        [id, this.now()]);
      if (enrollment) {
        if (!active || (flow.purpose === "ENROLL_PRIMARY" ? user.mfa_enrolled_at : !this.elevated(active))) return;
        const verified = await this.options.passkeys.register(credential, context);
        if (!verified) return;
        const added = single(await tx.query("INSERT INTO user_passkeys(id,user_id,credential_id,public_key,signature_count,kind) "
          + "VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (credential_id) DO NOTHING RETURNING id",
        [randomUUID(), user.id, verified.id, verified.publicKey, verified.count, flow.purpose === "ENROLL_PRIMARY" ? "PRIMARY" : "BACKUP"]));
        if (!added) return;
        await tx.query("UPDATE users SET mfa_enrolled_at=COALESCE(mfa_enrolled_at,$2) WHERE id=$1", [user.id, this.now()]);
        await this.audit(tx, "ENROLL_PASSKEY", user.id, active.id, request);
        return "COMPLETE" as const;
      }
      if (!credential || typeof credential !== "object" || !("id" in credential) || typeof credential.id !== "string") return;
      const key = (await this.passkeys(tx, user.id)).find(value =>
        value.credential_id === credential.id && (kind !== "recovery" || value.kind === "BACKUP"));
      if (!key) return;
      const count = await this.options.passkeys.verify(credential, context, {
        id: key.credential_id, publicKey: key.public_key, count: Number(key.signature_count),
      });
      if (count === undefined) return;
      await tx.query("UPDATE user_passkeys SET signature_count=$2 WHERE credential_id=$1", [key.credential_id, count]);
      if (kind === "recovery") {
        const parent = single(await tx.query("SELECT id FROM identity_flows WHERE id=$1 AND expires_at>$2 "
          + "AND security_version=$3 AND purpose='RECOVER_EMAIL'", [flow.parent_flow_id, this.now(), user.security_version]));
        if (!parent) return;
        await this.recover(tx, user, request);
        return "COMPLETE" as const;
      }
      if (!active) return;
      await this.audit(tx, "STEP_UP", user.id, active.id, request);
      return this.rotate(tx, active, new Date(+this.now() + lifetime));
    });
  }
}
