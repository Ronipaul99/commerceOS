export interface Sql {
  query<T extends object = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
}
export interface Database extends Sql {
  transaction<T>(action: (tx: Sql) => Promise<T>): Promise<T>;
}

export type GoogleIdentity = Readonly<{ subject: string; email: string; authoritativeEmail: boolean }>;
export interface GoogleProvider {
  origin: string;
  start(request: { state: string; nonce: string; challenge: string }): string;
  exchange(request: { code: string; state: string; nonce: string; verifier: string }, signal: AbortSignal): Promise<GoogleIdentity | undefined>;
}
export interface PasskeyVerifier {
  register(credential: unknown, context: Ceremony): Promise<{
    id: string; publicKey: Buffer; count: number;
  } | undefined>;
  verify(credential: unknown, context: Ceremony, known: {
    id: string; publicKey: Buffer; count: number;
  }): Promise<number | undefined>;
}
export interface Ceremony {
  challenge: string;
  origin: string;
  rpId: string;
  userHandle: string;
}
export interface StageRolePilot {
  tenantIds: readonly string[];
  access(tx: Sql, userId: string): Promise<{ kind: "OWNER" | "MEMBER"; tenants: readonly string[] } | undefined>;
}
export interface OwnerIdentityOptions {
  database: Database;
  google: GoogleProvider;
  passkeys: PasskeyVerifier;
  throttle(key: string, limit: number, seconds: number): Promise<boolean>;
  origin: string;
  keys: Readonly<{ jwt: Buffer; csrf: Buffer; otp: Buffer; lookup: Buffer; sealing: Buffer }>;
  stagePasswordEnabled?: boolean;
  localPasswordEnabled?: boolean;
  stagePasswordLinkEnabled?: boolean;
  stageRolePilot?: StageRolePilot;
  clock?: () => Date;
}

export type SyntheticIdentityOptions = OwnerIdentityOptions & { localPasskeysOptional?: boolean };

export type PasswordPurpose = "PASSWORD_REGISTER" | "PASSWORD_RESET";
export type EmailPurpose = "REGISTER" | "LOGIN" | "RECOVER_EMAIL" | "CONFIRM_GOOGLE_EMAIL" | "VERIFY_ENROLLMENT_CONTACT" | PasswordPurpose;
export type DeliveryPurpose = EmailPurpose | "PASSWORD_LINK";
export type PasskeyPurpose = "ENROLL_PRIMARY" | "ENROLL_BACKUP" | "STEP_UP" | "RECOVER_BACKUP";
export type Flow = {
  id: string;
  purpose: DeliveryPurpose | PasskeyPurpose | "LINK_PASSWORD";
  method: "GOOGLE" | "EMAIL_OTP" | "WEBAUTHN";
  binding_digest: Buffer;
  proof_digest: Buffer;
  address_digest: Buffer | null;
  sealed_context: Buffer | null;
  expires_at: Date;
  created_at: Date;
  status: string;
  attempts_left: number;
  user_id: string | null;
  session_id: string | null;
  security_version: string | null;
  parent_flow_id: string | null;
};
export type User = {
  id: string; status: string; security_version: string; security_changed_at: Date; mfa_enrolled_at: Date | null;
};
export type Identity = { id: string; user_id: string };
export type Session = {
  id: string;
  user_id: string;
  identity_id: string;
  security_version: string;
  generation: number;
  authenticated_at: Date;
  elevated_until: Date | null;
  idle_expires_at: Date;
  absolute_expires_at: Date;
  revoked_at: Date | null;
};
export type Passkey = {
  credential_id: string; public_key: Buffer; signature_count: string; kind: "PRIMARY" | "BACKUP";
};
