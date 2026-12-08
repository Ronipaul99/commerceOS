CREATE TABLE business_profile_proposals (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  id uuid NOT NULL,
  baseline_version integer,
  requested_effective_at timestamptz,
  profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object'),
  tax_registration bytea,
  bank_instructions bytea,
  protected_key_id varchar(24),
  protected_changes text[] NOT NULL,
  requires_distinct_reviewer boolean NOT NULL,
  maker_membership_id uuid NOT NULL,
  maker_user_id uuid NOT NULL,
  reviewer_membership_id uuid,
  reviewer_user_id uuid,
  revision integer NOT NULL DEFAULT 1 CHECK (revision IN (1, 2)),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PUBLISHED', 'REJECTED', 'WITHDRAWN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decision_reason varchar(32),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, maker_membership_id, maker_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, reviewer_membership_id, reviewer_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((protected_key_id IS NOT NULL) = (tax_registration IS NOT NULL OR bank_instructions IS NOT NULL)),
  CHECK ((status = 'PENDING' AND revision = 1 AND decided_at IS NULL AND decision_reason IS NULL AND reviewer_user_id IS NULL AND reviewer_membership_id IS NULL)
    OR (status <> 'PENDING' AND revision = 2 AND decided_at IS NOT NULL AND decision_reason IS NOT NULL AND reviewer_user_id IS NOT NULL AND reviewer_membership_id IS NOT NULL)),
  CHECK (status <> 'PUBLISHED' OR NOT requires_distinct_reviewer OR maker_user_id <> reviewer_user_id),
  CHECK (status <> 'WITHDRAWN' OR maker_user_id = reviewer_user_id)
);
CREATE INDEX business_profile_proposals_queue_idx ON business_profile_proposals(tenant_id, status, created_at, id);

CREATE TABLE business_profile_versions (
  tenant_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  proposal_id uuid NOT NULL,
  baseline_version integer,
  effective_at timestamptz NOT NULL,
  published_at timestamptz NOT NULL,
  schema_version smallint NOT NULL DEFAULT 1 CHECK (schema_version = 1),
  profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object'),
  tax_registration bytea,
  bank_instructions bytea,
  protected_key_id varchar(24),
  requires_distinct_reviewer boolean NOT NULL,
  maker_membership_id uuid NOT NULL,
  maker_user_id uuid NOT NULL,
  reviewer_membership_id uuid NOT NULL,
  reviewer_user_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, version),
  UNIQUE (tenant_id, proposal_id),
  UNIQUE (tenant_id, effective_at),
  FOREIGN KEY (tenant_id, proposal_id) REFERENCES business_profile_proposals(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, baseline_version) REFERENCES business_profile_versions(tenant_id, version) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, maker_membership_id, maker_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, reviewer_membership_id, reviewer_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((version = 1 AND baseline_version IS NULL) OR (version > 1 AND baseline_version IS NOT NULL AND baseline_version = version - 1)),
  CHECK (effective_at >= published_at),
  CHECK (NOT requires_distinct_reviewer OR maker_user_id <> reviewer_user_id),
  CHECK ((protected_key_id IS NOT NULL) = (tax_registration IS NOT NULL OR bank_instructions IS NOT NULL))
);
ALTER TABLE business_profile_proposals ADD FOREIGN KEY (tenant_id, baseline_version)
  REFERENCES business_profile_versions(tenant_id, version) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE business_profile_audit (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  version integer,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action varchar(12) NOT NULL CHECK (action IN ('SUBMITTED', 'PUBLISHED', 'REJECTED', 'WITHDRAWN')),
  reason varchar(32),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, proposal_id) REFERENCES business_profile_proposals(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, version) REFERENCES business_profile_versions(tenant_id, version) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((action = 'PUBLISHED') = (version IS NOT NULL))
);
CREATE INDEX business_profile_audit_timeline_idx ON business_profile_audit(tenant_id, occurred_at, id);

CREATE TABLE business_profile_commands (
  tenant_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  proposal_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, actor_membership_id, idempotency_key),
  FOREIGN KEY (tenant_id, proposal_id) REFERENCES business_profile_proposals(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE FUNCTION reject_business_profile_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Business profile history is immutable' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER business_profile_versions_immutable BEFORE UPDATE OR DELETE ON business_profile_versions
  FOR EACH ROW EXECUTE FUNCTION reject_business_profile_history_change();
CREATE TRIGGER business_profile_audit_immutable BEFORE UPDATE OR DELETE ON business_profile_audit
  FOR EACH ROW EXECUTE FUNCTION reject_business_profile_history_change();
