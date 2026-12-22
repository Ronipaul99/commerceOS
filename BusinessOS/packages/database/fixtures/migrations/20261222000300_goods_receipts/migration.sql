BEGIN;
ALTER TABLE purchase_orders ADD CONSTRAINT po_receipt_scope UNIQUE(tenant_id,id,branch_id,supplier_id);
CREATE TABLE goods_receipts (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  order_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  location_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  event_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  number bigint NOT NULL,
  po_version integer NOT NULL,
  receipt_sequence integer NOT NULL,
  currency text NOT NULL,
  exponent integer NOT NULL,
  delivery_key text NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  evidence bytea NOT NULL,
  posted_at timestamptz NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,number),
  UNIQUE(tenant_id,order_id,receipt_sequence),
  UNIQUE(tenant_id,supplier_id,delivery_key),
  UNIQUE(tenant_id,key_digest),
  UNIQUE(tenant_id,event_id),
  UNIQUE(tenant_id,id,order_id,po_version,branch_id,location_id),
  CHECK(number>0 AND receipt_sequence>0 AND exponent BETWEEN 0 AND 6 AND currency ~ '^[A-Z]{3}$'),
  FOREIGN KEY(tenant_id,order_id,branch_id,supplier_id) REFERENCES purchase_orders(tenant_id,id,branch_id,supplier_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,order_id,po_version) REFERENCES po_versions(tenant_id,order_id,version) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TABLE receipt_lines (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  order_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  po_version integer NOT NULL,
  position integer NOT NULL,
  sku text NOT NULL,
  unit text NOT NULL,
  scale integer NOT NULL,
  received numeric(24,8) NOT NULL,
  accepted numeric(24,8) NOT NULL,
  rejected numeric(24,8) NOT NULL,
  damaged numeric(24,8) NOT NULL,
  unit_cost_minor bigint NOT NULL,
  movement_id uuid,
  evidence bytea NOT NULL,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,receipt_id,variant_id),
  UNIQUE(tenant_id,receipt_id,position),
  UNIQUE(tenant_id,movement_id),
  UNIQUE(tenant_id,id,branch_id,location_id,variant_id),
  CHECK(received>0 AND received<>'NaN' AND accepted>=0 AND rejected>=0 AND damaged>=0 AND received=accepted+rejected+damaged),
  CHECK(position BETWEEN 1 AND 50 AND scale BETWEEN 0 AND 8 AND accepted=trunc(accepted,scale) AND rejected=trunc(rejected,scale) AND damaged=trunc(damaged,scale) AND unit_cost_minor>=0 AND (accepted>0)=(movement_id IS NOT NULL)),
  FOREIGN KEY(tenant_id,receipt_id,order_id,po_version,branch_id,location_id) REFERENCES goods_receipts(tenant_id,id,order_id,po_version,branch_id,location_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,order_id,po_version,variant_id) REFERENCES po_lines(tenant_id,order_id,version,variant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,location_id,variant_id,movement_id) REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TABLE receipt_dispositions (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  line_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  adjustment_id uuid NOT NULL,
  condition text NOT NULL,
  quantity numeric(24,8) NOT NULL,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,line_id,condition),
  UNIQUE(tenant_id,adjustment_id),
  CHECK(condition IN ('DAMAGED','DEFECTIVE') AND quantity>0 AND quantity<>'NaN'),
  FOREIGN KEY(tenant_id,line_id,branch_id,location_id,variant_id) REFERENCES receipt_lines(tenant_id,id,branch_id,location_id,variant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,location_id,variant_id,adjustment_id) REFERENCES adjustments(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX grn_history ON goods_receipts(tenant_id,branch_id,posted_at,id);
CREATE INDEX grn_totals ON receipt_lines(tenant_id,order_id,variant_id);
CREATE INDEX grn_custody ON receipt_dispositions(tenant_id,variant_id,location_id);

CREATE FUNCTION grn_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable goods receipt' USING ERRCODE='23514';
END $$;
CREATE TRIGGER grn_guard BEFORE UPDATE OR DELETE ON goods_receipts FOR EACH ROW EXECUTE FUNCTION grn_guard();
CREATE TRIGGER grn_line_guard BEFORE UPDATE OR DELETE ON receipt_lines FOR EACH ROW EXECUTE FUNCTION grn_guard();
CREATE TRIGGER grn_disposition_guard BEFORE UPDATE OR DELETE ON receipt_dispositions FOR EACH ROW EXECUTE FUNCTION grn_guard();

CREATE FUNCTION grn_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='goods_receipts' THEN
    IF NOT EXISTS (SELECT 1 FROM receipt_lines WHERE tenant_id=NEW.tenant_id AND receipt_id=NEW.id)
      OR NOT EXISTS (SELECT 1 FROM outbox_events WHERE tenant_id=NEW.tenant_id AND event_id=NEW.event_id
        AND aggregate_id=NEW.id AND branch_id=NEW.branch_id AND event_type='purchasing.goods_received') THEN
      RAISE EXCEPTION 'Missing receipt evidence' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='receipt_lines' THEN
    PERFORM 1 FROM purchase_orders WHERE tenant_id=NEW.tenant_id AND id=NEW.order_id AND version=NEW.po_version FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM po_lines l JOIN po_versions v USING(tenant_id,order_id,version)
      WHERE l.tenant_id=NEW.tenant_id AND l.order_id=NEW.order_id AND l.version=NEW.po_version AND l.variant_id=NEW.variant_id
      AND v.status IN ('APPROVED','PARTIALLY_CLOSED') AND l.unit=NEW.unit AND l.scale=NEW.scale
      AND l.sku=NEW.sku AND l.unit_cost_minor=NEW.unit_cost_minor
      AND l.quantity-l.cancelled >= (SELECT sum(received) FROM receipt_lines WHERE tenant_id=l.tenant_id
        AND order_id=l.order_id AND variant_id=l.variant_id))
      OR (NEW.accepted>0 AND NOT EXISTS(SELECT 1 FROM stock_movements m WHERE m.tenant_id=NEW.tenant_id
        AND m.id=NEW.movement_id AND m.operation='RECEIPT' AND m.signed_quantity=NEW.accepted
        AND m.reference='GRN/'||upper(NEW.id::text) AND m.unit=NEW.unit AND m.scale=NEW.scale))
      OR (NEW.damaged>0)<>EXISTS(SELECT 1 FROM receipt_dispositions WHERE tenant_id=NEW.tenant_id AND line_id=NEW.id AND condition='DAMAGED')
      OR (NEW.rejected>0)<>EXISTS(SELECT 1 FROM receipt_dispositions WHERE tenant_id=NEW.tenant_id AND line_id=NEW.id AND condition='DEFECTIVE')
    THEN RAISE EXCEPTION 'Invalid receipt line' USING ERRCODE='23514'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM receipt_lines l JOIN adjustments a ON a.tenant_id=l.tenant_id
      WHERE l.tenant_id=NEW.tenant_id AND l.id=NEW.line_id AND a.id=NEW.adjustment_id
        AND a.source_type='INSPECTED_LINE' AND a.source_ref=NEW.id::text AND a.kind='DAMAGED_INBOUND'
        AND a.reason_code=NEW.condition AND a.quantity=NEW.quantity AND a.unit=l.unit AND a.requires_review
        AND NEW.quantity=CASE WHEN NEW.condition='DAMAGED' THEN l.damaged ELSE l.rejected END)
    THEN RAISE EXCEPTION 'Invalid inspection link' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER grn_evidence AFTER INSERT ON goods_receipts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION grn_evidence();
CREATE CONSTRAINT TRIGGER grn_evidence AFTER INSERT ON receipt_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION grn_evidence();
CREATE CONSTRAINT TRIGGER grn_evidence AFTER INSERT ON receipt_dispositions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION grn_evidence();
COMMIT;
