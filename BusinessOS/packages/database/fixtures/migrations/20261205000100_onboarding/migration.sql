CREATE TABLE onboarding_flows (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  status varchar(16) NOT NULL CHECK (status IN ('IN_PROGRESS', 'READY_FOR_REVIEW', 'ACTIVE')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision BETWEEN 1 AND 9007199254740991),
  policy_revision varchar(32) NOT NULL,
  evidence_version char(64) CHECK (evidence_version ~ '^[0-9a-f]{64}$'),
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  activated_at timestamptz,
  CHECK ((status IN ('READY_FOR_REVIEW', 'ACTIVE')) = (evidence_version IS NOT NULL)),
  CHECK ((reviewed_at IS NOT NULL) = (evidence_version IS NOT NULL)),
  CHECK ((status = 'ACTIVE') = (activated_at IS NOT NULL)),
  CHECK (activated_at IS NULL OR activated_at >= reviewed_at),
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE onboarding_steps (
  tenant_id uuid NOT NULL REFERENCES onboarding_flows(tenant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  step_key varchar(24) NOT NULL CHECK (step_key IN ('OWNER_BUSINESS', 'LEGAL_ADDRESS', 'BRANCH_LOCATIONS',
    'CATALOG_POLICIES', 'DATA_IMPORT', 'PRICE_TAX_INVOICE', 'PAYMENT_COLLECTIONS', 'FULFILMENT_RETURNS', 'TEAM_CHANNELS', 'GO_LIVE_CHECK')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision BETWEEN 1 AND 9007199254740991),
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object' AND octet_length(draft::text) <= 2048),
  skipped text[] NOT NULL DEFAULT '{}' CHECK (cardinality(skipped) <= 4 AND array_position(skipped, NULL) IS NULL),
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, step_key),
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE onboarding_commands (
  tenant_id uuid NOT NULL REFERENCES onboarding_flows(tenant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, actor_membership_id, idempotency_key),
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE onboarding_activation_audit (
  tenant_id uuid PRIMARY KEY REFERENCES onboarding_flows(tenant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  flow_revision bigint NOT NULL CHECK (flow_revision BETWEEN 1 AND 9007199254740991),
  evidence_version char(64) NOT NULL CHECK (evidence_version ~ '^[0-9a-f]{64}$'),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE FUNCTION protect_onboarding_activation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'onboarding_activation_audit' THEN
    RAISE EXCEPTION 'Onboarding activation audit is immutable' USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'onboarding_flows' THEN
    IF OLD.status = 'ACTIVE' THEN
      RAISE EXCEPTION 'Activated onboarding flow is immutable' USING ERRCODE = '55000';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM onboarding_flows WHERE tenant_id = OLD.tenant_id AND status = 'ACTIVE') THEN
      RAISE EXCEPTION 'Activated onboarding steps are immutable' USING ERRCODE = '55000';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER onboarding_flow_immutable BEFORE UPDATE OR DELETE ON onboarding_flows
  FOR EACH ROW EXECUTE FUNCTION protect_onboarding_activation();
CREATE TRIGGER onboarding_step_immutable BEFORE UPDATE OR DELETE ON onboarding_steps
  FOR EACH ROW EXECUTE FUNCTION protect_onboarding_activation();
CREATE TRIGGER onboarding_activation_immutable BEFORE UPDATE OR DELETE ON onboarding_activation_audit
  FOR EACH ROW EXECUTE FUNCTION protect_onboarding_activation();
