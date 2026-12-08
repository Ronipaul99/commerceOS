ALTER TABLE user_identities DROP CONSTRAINT user_identities_method_check;
ALTER TABLE user_identities ADD CONSTRAINT user_identities_method_check
  CHECK (method IN ('GOOGLE', 'EMAIL_OTP', 'EMAIL_PASSWORD'));

ALTER TABLE identity_flows DROP CONSTRAINT identity_flows_check1;
ALTER TABLE identity_flows ADD CONSTRAINT identity_flows_method_purpose_check
  CHECK ((method = 'GOOGLE' AND purpose IN ('REGISTER', 'LOGIN')) OR
         (method = 'EMAIL_OTP' AND purpose IN ('REGISTER', 'LOGIN', 'CONFIRM_GOOGLE_EMAIL',
           'VERIFY_ENROLLMENT_CONTACT', 'RECOVER_EMAIL', 'PASSWORD_REGISTER', 'PASSWORD_RESET')) OR
         (method = 'WEBAUTHN' AND purpose IN ('ENROLL_PRIMARY', 'ENROLL_BACKUP', 'STEP_UP', 'RECOVER_BACKUP')));

CREATE TABLE owner_password_credentials (
  identity_id uuid PRIMARY KEY REFERENCES user_identities(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  verifier bytea NOT NULL CHECK (octet_length(verifier) = 48)
);
