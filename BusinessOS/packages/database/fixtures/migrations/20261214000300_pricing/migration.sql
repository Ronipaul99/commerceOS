CREATE TABLE pricing_policies (
  tenant_id uuid NOT NULL,
  version integer NOT NULL,
  currency varchar(3) NOT NULL,
  exponent smallint NOT NULL,
  rounding varchar(12) NOT NULL,
  treatment text,
  authority text NOT NULL,
  effective_from timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,version),
  UNIQUE (tenant_id,effective_from),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (version>0 AND exponent BETWEEN 0 AND 6 AND currency ~ '^[A-Z]{3}$' AND rounding='HALF_EVEN')
);

CREATE TABLE price_lists (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid,
  channel_code varchar(32),
  revision integer NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE NULLS NOT DISTINCT (tenant_id,branch_id,channel_code),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision>0)
);

CREATE TABLE product_cost_snapshots (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  variant_id uuid NOT NULL,
  policy_version integer NOT NULL,
  cost_minor bigint NOT NULL,
  captured_at timestamptz NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,variant_id,id),
  FOREIGN KEY (tenant_id,membership_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,policy_version) REFERENCES pricing_policies(tenant_id,version) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (cost_minor>=0)
);

CREATE TABLE prices (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  list_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  revision integer NOT NULL,
  valid_from timestamptz NOT NULL,
  valid_until timestamptz,
  sale_minor bigint NOT NULL,
  comparison_minor bigint,
  tax_display varchar(14) NOT NULL,
  policy_version integer NOT NULL,
  cost_snapshot_id uuid,
  supersedes_id uuid,
  recorded_at timestamptz NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,list_id,variant_id,id),
  UNIQUE (tenant_id,list_id,variant_id,revision,valid_from),
  FOREIGN KEY (tenant_id,membership_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,policy_version) REFERENCES pricing_policies(tenant_id,version) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,list_id) REFERENCES price_lists(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,variant_id,cost_snapshot_id) REFERENCES product_cost_snapshots(tenant_id,variant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,list_id,variant_id,supersedes_id) REFERENCES prices(tenant_id,list_id,variant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision>0 AND sale_minor>=0 AND comparison_minor>=0),
  CHECK (valid_until>valid_from),
  CHECK (tax_display IN ('INCLUSIVE','EXCLUSIVE','UNCONFIGURED'))
);

CREATE INDEX prices_effective ON prices(tenant_id,variant_id,list_id,valid_from);

CREATE INDEX prices_replacements ON prices(tenant_id,supersedes_id);

CREATE TABLE pricing_commands (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  key varchar(128) NOT NULL,
  action varchar(20) NOT NULL,
  fingerprint varchar(64) NOT NULL,
  request_id varchar(128) NOT NULL,
  receipt jsonb NOT NULL,
  evidence jsonb NOT NULL,
  occurred_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,membership_id,key),
  FOREIGN KEY (tenant_id,membership_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (action IN ('PRICE_SAVED','PRICE_OVERRIDDEN'))
);

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK (resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST','PRICE','PRICE_OVERRIDE'));

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_source_domain_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_source_domain_check CHECK (source_domain IN
  ('BRANCH','ROLE','PROFILE','ONBOARDING','EMPLOYEE','IMPORT','STOCK','EXPORT','SUPPORT','REPORT','PRIVACY','PRICING'));



CREATE FUNCTION pricing_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable pricing record';
END $$;
CREATE TRIGGER pricing_policies_immutable BEFORE UPDATE OR DELETE ON pricing_policies FOR EACH ROW EXECUTE FUNCTION pricing_immutable();
CREATE TRIGGER prices_immutable BEFORE UPDATE OR DELETE ON prices FOR EACH ROW EXECUTE FUNCTION pricing_immutable();
CREATE TRIGGER pricing_commands_immutable BEFORE UPDATE OR DELETE ON pricing_commands FOR EACH ROW EXECUTE FUNCTION pricing_immutable();
CREATE TRIGGER product_cost_snapshots_immutable BEFORE UPDATE OR DELETE ON product_cost_snapshots FOR EACH ROW EXECUTE FUNCTION pricing_immutable();
