CREATE TABLE users (
  id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('ACTIVE', 'RECOVERY_LOCKED', 'SUSPENDED')),
  security_version bigint NOT NULL DEFAULT 1 CHECK (security_version > 0),
  security_changed_at timestamptz NOT NULL DEFAULT now(),
  mfa_enrolled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_verified_emails (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  address_digest bytea NOT NULL UNIQUE CHECK (octet_length(address_digest) = 32),
  sealed_address bytea NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_identities (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('GOOGLE', 'EMAIL_OTP')),
  issuer_key varchar(64) NOT NULL,
  provider_subject varchar(255) NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer_key, provider_subject),
  UNIQUE (id, user_id)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  identity_id uuid NOT NULL,
  security_version bigint NOT NULL CHECK (security_version > 0),
  generation integer NOT NULL DEFAULT 1 CHECK (generation > 0),
  authenticated_at timestamptz NOT NULL DEFAULT now(),
  elevated_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_rotated_at timestamptz NOT NULL DEFAULT now(),
  idle_expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revocation_reason text CHECK (revocation_reason IN ('LOGOUT', 'LOGOUT_ALL', 'RECOVERY', 'REFRESH_REUSE')),
  CHECK (idle_expires_at <= absolute_expires_at),
  CHECK ((revoked_at IS NULL) = (revocation_reason IS NULL)),
  UNIQUE (id, user_id),
  FOREIGN KEY (identity_id, user_id) REFERENCES user_identities(id, user_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX sessions_user_id_revoked_at_idx ON sessions(user_id, revoked_at);

CREATE TABLE session_refresh_credentials (
  session_id uuid NOT NULL REFERENCES sessions(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  generation integer NOT NULL CHECK (generation > 0),
  credential_digest bytea NOT NULL UNIQUE CHECK (octet_length(credential_digest) = 32),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  PRIMARY KEY (session_id, generation)
);

CREATE TABLE identity_flows (
  id uuid PRIMARY KEY,
  method text NOT NULL CHECK (method IN ('GOOGLE', 'EMAIL_OTP', 'WEBAUTHN')),
  purpose text NOT NULL,
  binding_digest bytea NOT NULL CHECK (octet_length(binding_digest) = 32),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'EXCHANGING', 'COMPLETED', 'ABANDONED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  user_id uuid REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  session_id uuid,
  security_version bigint CHECK (security_version > 0),
  parent_flow_id uuid REFERENCES identity_flows(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  proof_digest bytea NOT NULL CHECK (octet_length(proof_digest) = 32),
  address_digest bytea CHECK (octet_length(address_digest) = 32),
  sealed_context bytea,
  attempts_left integer NOT NULL DEFAULT 1 CHECK (attempts_left BETWEEN 0 AND 5),
  CHECK (session_id IS NULL OR user_id IS NOT NULL),
  CHECK ((method = 'GOOGLE' AND purpose IN ('REGISTER', 'LOGIN')) OR
         (method = 'EMAIL_OTP' AND purpose IN ('REGISTER', 'LOGIN', 'CONFIRM_GOOGLE_EMAIL', 'VERIFY_ENROLLMENT_CONTACT', 'RECOVER_EMAIL')) OR
         (method = 'WEBAUTHN' AND purpose IN ('ENROLL_PRIMARY', 'ENROLL_BACKUP', 'STEP_UP', 'RECOVER_BACKUP'))),
  CHECK (expires_at > created_at),
  FOREIGN KEY (session_id, user_id) REFERENCES sessions(id, user_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX identity_flows_google_state_idx ON identity_flows(proof_digest) WHERE method = 'GOOGLE';
CREATE INDEX identity_flows_expires_at_idx ON identity_flows(expires_at);
CREATE INDEX identity_flows_binding_digest_purpose_idx ON identity_flows(binding_digest, purpose);

CREATE TABLE user_passkeys (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  credential_id varchar(1024) NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  signature_count bigint NOT NULL CHECK (signature_count >= 0),
  kind text NOT NULL CHECK (kind IN ('PRIMARY', 'BACKUP')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX user_passkeys_user_id_idx ON user_passkeys(user_id);

CREATE TABLE identity_email_deliveries (
  id uuid PRIMARY KEY,
  flow_id uuid NOT NULL UNIQUE REFERENCES identity_flows(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  payload bytea,
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK ((state IN ('PENDING', 'SENDING')) = (payload IS NOT NULL))
);
CREATE INDEX identity_email_deliveries_state_next_attempt_at_idx ON identity_email_deliveries(state,next_attempt_at);

CREATE TABLE identity_audit (
  id uuid PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  session_id uuid,
  event text NOT NULL CHECK (event IN ('REGISTER', 'LOGIN', 'REFRESH_REUSE', 'LOGOUT', 'LOGOUT_ALL', 'RECOVER', 'ENROLL_PASSKEY', 'STEP_UP')),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK (session_id IS NULL OR user_id IS NOT NULL),
  FOREIGN KEY (session_id,user_id) REFERENCES sessions(id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX identity_audit_user_id_occurred_at_id_idx ON identity_audit(user_id, occurred_at, id);
