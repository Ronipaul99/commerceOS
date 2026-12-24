BEGIN;
ALTER TABLE goods_receipts ADD CONSTRAINT grn_bill_scope UNIQUE(tenant_id,id,order_id);

CREATE TABLE supplier_bills (
  tenant_id uuid NOT NULL, id uuid NOT NULL, number bigint NOT NULL CHECK(number>0),
  order_id uuid NOT NULL, po_version integer NOT NULL, supplier_id uuid NOT NULL, branch_id uuid NOT NULL,
  member_id uuid NOT NULL, user_id uuid NOT NULL, event_id uuid NOT NULL, correlation_id uuid NOT NULL,
  invoice_key text NOT NULL, key_digest text NOT NULL, fingerprint text NOT NULL, evidence bytea NOT NULL,
  invoice_date date NOT NULL, due_date date NOT NULL CHECK(due_date>=invoice_date),
  currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'), exponent integer NOT NULL CHECK(exponent BETWEEN 0 AND 6),
  total_minor bigint NOT NULL CHECK(total_minor BETWEEN 0 AND 999999999999999999),
  comparison text NOT NULL CHECK(comparison IN ('MATCHED','REVIEW')),
  snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,number), UNIQUE(tenant_id,id,order_id),
  UNIQUE(tenant_id,supplier_id,invoice_key), UNIQUE(tenant_id,key_digest), UNIQUE(tenant_id,event_id),
  FOREIGN KEY(tenant_id,order_id,branch_id,supplier_id) REFERENCES purchase_orders(tenant_id,id,branch_id,supplier_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,order_id,po_version) REFERENCES po_versions(tenant_id,order_id,version) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX supplier_bills_due ON supplier_bills(tenant_id,due_date,id);
CREATE TABLE supplier_bill_receipts (
  tenant_id uuid NOT NULL, bill_id uuid NOT NULL, receipt_id uuid NOT NULL, order_id uuid NOT NULL,
  PRIMARY KEY(tenant_id,receipt_id),
  FOREIGN KEY(tenant_id,bill_id,order_id) REFERENCES supplier_bills(tenant_id,id,order_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,receipt_id,order_id) REFERENCES goods_receipts(tenant_id,id,order_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX supplier_bill_links ON supplier_bill_receipts(tenant_id,bill_id);

CREATE FUNCTION supplier_bill_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Immutable supplier evidence' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='supplier_bills' THEN
    IF NOT coalesce(NEW.snapshot->>'totalMinor'=NEW.total_minor::text AND NEW.snapshot->>'comparison'=NEW.comparison
      AND NEW.snapshot->>'currency'=NEW.currency AND NEW.snapshot->>'exponent'=NEW.exponent::text
      AND jsonb_array_length(NEW.snapshot->'lines') BETWEEN 1 AND 50
      AND jsonb_array_length(NEW.snapshot->'receipts') BETWEEN 1 AND 50
      AND jsonb_array_length(NEW.snapshot->'receipts')=(SELECT count(*) FROM supplier_bill_receipts
        WHERE tenant_id=NEW.tenant_id AND bill_id=NEW.id),false)
      OR NOT EXISTS (SELECT 1 FROM outbox_events WHERE tenant_id=NEW.tenant_id AND event_id=NEW.event_id
        AND aggregate_id=NEW.id AND branch_id=NEW.branch_id AND event_type='purchasing.supplier_bill_recorded'
        AND causation_id=NEW.order_id AND consumer='bill-verification') THEN
      RAISE EXCEPTION 'Incomplete draft payable' USING ERRCODE='23514';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM supplier_bills b JOIN goods_receipts r ON r.tenant_id=b.tenant_id AND r.id=NEW.receipt_id
    WHERE b.tenant_id=NEW.tenant_id AND b.id=NEW.bill_id AND b.currency=r.currency AND b.exponent=r.exponent
      AND b.snapshot->'receipts' @> jsonb_build_array(jsonb_build_object('id',NEW.receipt_id))) THEN
    RAISE EXCEPTION 'Unmatched receipt' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bill_immutable BEFORE UPDATE OR DELETE ON supplier_bills FOR EACH ROW EXECUTE FUNCTION supplier_bill_guard();
CREATE TRIGGER bill_links_immutable BEFORE UPDATE OR DELETE ON supplier_bill_receipts FOR EACH ROW EXECUTE FUNCTION supplier_bill_guard();
CREATE CONSTRAINT TRIGGER bill_evidence AFTER INSERT ON supplier_bills DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION supplier_bill_guard();
CREATE CONSTRAINT TRIGGER bill_link_evidence AFTER INSERT ON supplier_bill_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION supplier_bill_guard();
COMMIT;
