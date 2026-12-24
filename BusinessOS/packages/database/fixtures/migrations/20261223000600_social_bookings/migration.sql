BEGIN;
-- Serialize the historical link pass with any older session writers.
LOCK TABLE social_session_actions IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE social_bookings (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid NOT NULL,
  session_id uuid NOT NULL,
  source_event_id uuid NOT NULL,
  hold_version integer NOT NULL,
  created_at timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 3),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,source_event_id),
  UNIQUE (tenant_id,session_id,hold_version),
  FOREIGN KEY (tenant_id,id) REFERENCES reservations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id,session_id) REFERENCES social_sessions(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,session_id,hold_version) REFERENCES social_session_actions(tenant_id,session_id,version) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX social_booking_history ON social_bookings(tenant_id,branch_id,created_at,id);

CREATE FUNCTION validate_booking_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND
      (NEW.version<>OLD.version+1 OR (to_jsonb(NEW)-'version')<>(to_jsonb(OLD)-'version'))) THEN
    RAISE EXCEPTION 'Immutable booking source' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM social_session_actions a
    JOIN social_sessions s ON s.tenant_id=a.tenant_id AND s.id=a.session_id
    JOIN reservations r ON r.tenant_id=a.tenant_id AND r.id=a.reservation_id
    WHERE a.tenant_id=NEW.tenant_id AND a.session_id=NEW.session_id AND a.version=NEW.hold_version
      AND a.action='HOLD' AND a.event_id=NEW.source_event_id AND a.created_at=NEW.created_at
      AND a.reservation_id=NEW.id AND a.branch_id=NEW.branch_id AND r.branch_id=a.branch_id
      AND r.location_id=s.location_id AND r.variant_id=a.variant_id AND r.source_type='SOCIAL' AND r.source_id=a.event_id
  ) THEN RAISE EXCEPTION 'Invalid booking source' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_source BEFORE INSERT OR UPDATE OR DELETE ON social_bookings
  FOR EACH ROW EXECUTE FUNCTION validate_booking_source();

INSERT INTO social_bookings(tenant_id,id,branch_id,session_id,source_event_id,hold_version,created_at)
  SELECT tenant_id,reservation_id,branch_id,session_id,event_id,version,created_at
  FROM social_session_actions WHERE action='HOLD';

-- Also cover writes made while an older compatible server is draining.
CREATE FUNCTION link_session_booking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO social_bookings(tenant_id,id,branch_id,session_id,source_event_id,hold_version,created_at)
    VALUES(NEW.tenant_id,NEW.reservation_id,NEW.branch_id,NEW.session_id,NEW.event_id,NEW.version,NEW.created_at);
  RETURN NEW;
END $$;
CREATE TRIGGER link_booking AFTER INSERT ON social_session_actions FOR EACH ROW WHEN (NEW.action='HOLD')
  EXECUTE FUNCTION link_session_booking();

CREATE TABLE social_booking_actions (
  tenant_id uuid NOT NULL,
  booking_id uuid NOT NULL,
  version integer NOT NULL CHECK (version IN (2,3)),
  action text NOT NULL CHECK (action IN ('REQUEST','CANCEL','CONVERT')),
  actor_id uuid NOT NULL,
  actor_user uuid NOT NULL,
  created_at timestamptz NOT NULL,
  event_id uuid NOT NULL,
  request_id uuid NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  price_digest text,
  amount_minor bigint,
  currency text,
  allocation_line_id uuid,
  receipt jsonb NOT NULL,
  PRIMARY KEY(tenant_id,booking_id,version),
  UNIQUE(tenant_id,actor_id,key_digest),
  UNIQUE(tenant_id,event_id),
  UNIQUE(tenant_id,allocation_line_id),
  UNIQUE(tenant_id,booking_id,action),
  FOREIGN KEY(tenant_id,booking_id) REFERENCES social_bookings(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,actor_id,actor_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((action='CONVERT')=(allocation_line_id IS NOT NULL)),
  CHECK ((action<>'CANCEL')=(price_digest IS NOT NULL)),
  CHECK ((action='REQUEST')=(amount_minor IS NOT NULL) AND (action='REQUEST')=(currency IS NOT NULL)),
  CHECK (amount_minor>0 AND currency='INR')
);
CREATE UNIQUE INDEX social_booking_terminal ON social_booking_actions(tenant_id,booking_id) WHERE action<>'REQUEST';
CREATE FUNCTION protect_booking_action() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Immutable booking history' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM social_bookings b JOIN reservations r ON r.tenant_id=b.tenant_id AND r.id=b.id
    WHERE b.tenant_id=NEW.tenant_id AND b.id=NEW.booking_id AND b.version=NEW.version
      AND CASE NEW.action WHEN 'CONVERT' THEN r.state='CONSUMED' AND r.allocation_line_id=NEW.allocation_line_id
        WHEN 'CANCEL' THEN r.state='RELEASED'
        ELSE r.state='ACTIVE' AND NEW.created_at<r.expires_at END
  ) THEN RAISE EXCEPTION 'Invalid booking outcome' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_history BEFORE INSERT OR UPDATE OR DELETE ON social_booking_actions
  FOR EACH ROW EXECUTE FUNCTION protect_booking_action();
COMMIT;
