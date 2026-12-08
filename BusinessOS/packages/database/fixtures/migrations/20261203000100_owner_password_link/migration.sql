ALTER TABLE identity_flows DROP CONSTRAINT identity_flows_method_purpose_check;
ALTER TABLE identity_flows ADD CONSTRAINT identity_flows_method_purpose_check
  CHECK ((method = 'GOOGLE' AND purpose IN ('REGISTER', 'LOGIN', 'LINK_PASSWORD')) OR
         (method = 'EMAIL_OTP' AND purpose IN ('REGISTER', 'LOGIN', 'CONFIRM_GOOGLE_EMAIL',
           'VERIFY_ENROLLMENT_CONTACT', 'RECOVER_EMAIL', 'PASSWORD_REGISTER', 'PASSWORD_RESET', 'PASSWORD_LINK')) OR
         (method = 'WEBAUTHN' AND purpose IN ('ENROLL_PRIMARY', 'ENROLL_BACKUP', 'STEP_UP', 'RECOVER_BACKUP')));

ALTER TABLE identity_flows ADD CONSTRAINT identity_flows_password_link_binding_check
  CHECK (purpose NOT IN ('LINK_PASSWORD', 'PASSWORD_LINK') OR
         (user_id IS NOT NULL AND session_id IS NOT NULL AND security_version IS NOT NULL AND
          (purpose = 'LINK_PASSWORD' OR (parent_flow_id IS NOT NULL AND address_digest IS NOT NULL))));

ALTER TABLE identity_audit DROP CONSTRAINT identity_audit_event_check;
ALTER TABLE identity_audit ADD CONSTRAINT identity_audit_event_check
  CHECK (event IN ('REGISTER', 'LOGIN', 'REFRESH_REUSE', 'LOGOUT', 'LOGOUT_ALL', 'RECOVER',
    'ENROLL_PASSKEY', 'STEP_UP', 'PASSWORD_LINK'));

ALTER TABLE sessions DROP CONSTRAINT sessions_revocation_reason_check;
ALTER TABLE sessions ADD CONSTRAINT sessions_revocation_reason_check
  CHECK (revocation_reason IN ('LOGOUT', 'LOGOUT_ALL', 'RECOVERY', 'REFRESH_REUSE', 'PASSWORD_LINK'));
