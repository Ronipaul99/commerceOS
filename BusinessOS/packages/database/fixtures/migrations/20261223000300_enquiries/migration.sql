BEGIN;

CREATE TABLE enquiries (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid NOT NULL,
  customer_id uuid,
  channel text NOT NULL,
  priority text NOT NULL,
  private_data bytea NOT NULL,
  interest_key text NOT NULL,
  task_id uuid NOT NULL,
  stage text NOT NULL,
  version integer NOT NULL,
  assignee_id uuid NOT NULL,
  assignee_user uuid NOT NULL,
  due_at timestamptz NOT NULL,
  task_state text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,customer_id) REFERENCES customers(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,assignee_id,assignee_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,task_id),
  CHECK (stage IN ('NEW','CONTACTED','QUOTED','WON','LOST','EXPIRED')),
  CHECK (task_state IN ('OPEN','COMPLETED','DISMISSED')),
  CHECK (version>0),
  CHECK (priority IN ('NORMAL','HIGH')),
  CHECK (channel IN ('INSTAGRAM','WHATSAPP','FACEBOOK','PHONE','IN_STORE','OTHER')),
  CHECK (task_state<>'OPEN' OR stage IN ('NEW','CONTACTED','QUOTED'))
);
CREATE INDEX enquiry_directory ON enquiries(tenant_id,branch_id,due_at,id);
CREATE INDEX enquiry_queue ON enquiries(tenant_id,branch_id,assignee_id,task_state,due_at,id);
CREATE INDEX enquiry_interest ON enquiries(tenant_id,branch_id,channel,interest_key);

CREATE TABLE enquiry_activities (
  tenant_id uuid NOT NULL,
  enquiry_id uuid NOT NULL,
  stage text NOT NULL,
  version integer NOT NULL,
  assignee_id uuid NOT NULL,
  assignee_user uuid NOT NULL,
  due_at timestamptz NOT NULL,
  task_state text NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  event_id uuid NOT NULL,
  request_id uuid NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  note bytea NOT NULL,
  photo bytea,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,enquiry_id) REFERENCES enquiries(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,assignee_id,assignee_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,enquiry_id,version),
  UNIQUE(tenant_id,member_id,key_digest),
  UNIQUE(tenant_id,event_id),
  CHECK (stage IN ('NEW','CONTACTED','QUOTED','WON','LOST','EXPIRED')),
  CHECK (task_state IN ('OPEN','COMPLETED','DISMISSED')),
  CHECK (version>0),
  CHECK (action IN ('CREATE','STAGE','NOTE','SCHEDULE','COMPLETE','REOPEN')),
  CHECK ((action='CREATE')=(version=1)),
  CHECK (photo IS NULL OR action='NOTE')
);

CREATE FUNCTION protect_enquiry_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Enquiry history is append-only' USING ERRCODE='23514';
END $$;
CREATE TRIGGER immutable_enquiry_activity BEFORE UPDATE OR DELETE ON enquiry_activities
  FOR EACH ROW EXECUTE FUNCTION protect_enquiry_activity();
COMMIT;
