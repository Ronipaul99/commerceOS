BEGIN;

CREATE TABLE social_sessions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  host_id uuid NOT NULL,
  host_user uuid NOT NULL,
  channel text NOT NULL,
  metadata bytea NOT NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  version integer NOT NULL,
  FOREIGN KEY(tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,host_id,host_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,branch_id,id),
  CHECK (version>0),
  CHECK (ended_at IS NULL OR ended_at>=started_at),
  CHECK (channel IN ('INSTAGRAM','FACEBOOK','WHATSAPP','OTHER'))
);

CREATE INDEX social_sessions_list ON social_sessions(tenant_id,branch_id,started_at,id);

CREATE TABLE social_session_actions (
  tenant_id uuid NOT NULL,
  session_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  version integer NOT NULL,
  action text NOT NULL,
  actor_id uuid NOT NULL,
  actor_user uuid NOT NULL,
  assignee_id uuid,
  assignee_user uuid,
  variant_id uuid,
  sku text,
  queue_version integer,
  customer_id uuid,
  reservation_id uuid,
  note bytea,
  created_at timestamptz NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  event_id uuid NOT NULL,
  request_id uuid NOT NULL,
  FOREIGN KEY(tenant_id,branch_id,session_id) REFERENCES social_sessions(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,actor_id,actor_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,assignee_id,assignee_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,customer_id) REFERENCES customers(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,reservation_id) REFERENCES reservations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,session_id,version),
  UNIQUE(tenant_id,actor_id,key_digest),
  UNIQUE(tenant_id,event_id),
  UNIQUE(tenant_id,reservation_id),
  CHECK ((assignee_id IS NULL)=(assignee_user IS NULL)),
  CHECK (action IN ('START','QUEUE','HOLD','CLOSE') AND version>0),
  CHECK ((action='START')=(version=1)),
  CHECK ((action IN ('QUEUE','HOLD'))=(variant_id IS NOT NULL) AND (variant_id IS NULL)=(sku IS NULL) AND (variant_id IS NULL)=(assignee_id IS NULL)),
  CHECK ((action='HOLD')=(customer_id IS NOT NULL) AND (customer_id IS NULL)=(reservation_id IS NULL) AND (customer_id IS NULL)=(queue_version IS NULL) AND (customer_id IS NULL)=(note IS NULL)),
  CHECK (queue_version IS NULL OR queue_version<version)
);

CREATE INDEX social_session_actions_list ON social_session_actions(tenant_id,session_id,action,version);

CREATE FUNCTION protect_social_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Immutable session history' USING ERRCODE='23514';
  END IF;
  IF NEW.action='HOLD' AND NOT EXISTS (
    SELECT 1 FROM social_session_actions q JOIN social_sessions s ON s.tenant_id=q.tenant_id AND s.id=q.session_id
    JOIN reservations r ON r.tenant_id=q.tenant_id AND r.id=NEW.reservation_id
    WHERE q.tenant_id=NEW.tenant_id AND q.session_id=NEW.session_id AND q.version=NEW.queue_version
      AND q.action='QUEUE' AND q.variant_id=NEW.variant_id AND q.sku=NEW.sku
      AND r.source_type='SOCIAL' AND r.source_id=NEW.event_id AND r.variant_id=q.variant_id
      AND r.branch_id=q.branch_id AND r.location_id=s.location_id AND r.maker_membership_id=NEW.actor_id
  ) THEN RAISE EXCEPTION 'Invalid session hold' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_social_actions BEFORE INSERT OR UPDATE OR DELETE ON social_session_actions
  FOR EACH ROW EXECUTE FUNCTION protect_social_history();
COMMIT;
