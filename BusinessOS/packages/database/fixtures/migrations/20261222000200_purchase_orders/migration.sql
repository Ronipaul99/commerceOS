BEGIN;
CREATE TABLE purchase_orders (
 tenant_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, supplier_id uuid NOT NULL,
 number bigint NOT NULL CHECK(number>0), version integer NOT NULL CHECK(version>0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,number),
 FOREIGN KEY(tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,supplier_id) REFERENCES suppliers(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TABLE po_versions (
 tenant_id uuid NOT NULL, order_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 member_id uuid NOT NULL, user_id uuid NOT NULL, command_key text NOT NULL, fingerprint text NOT NULL,
 action text NOT NULL CHECK(action IN ('CREATE','REVISE','APPROVE','CLOSE','CANCEL')),
 status text NOT NULL CHECK(status IN ('DRAFT','APPROVED','PARTIALLY_CLOSED','CLOSED','CANCELLED')),
 reason text NOT NULL, snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 event_id uuid NOT NULL UNIQUE, request_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,order_id,version), UNIQUE(tenant_id,member_id,command_key),
 FOREIGN KEY(tenant_id,order_id) REFERENCES purchase_orders(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((action IN ('CREATE','REVISE') AND status='DRAFT') OR (action='APPROVE' AND status='APPROVED')
   OR (action='CLOSE' AND status IN ('PARTIALLY_CLOSED','CLOSED')) OR (action='CANCEL' AND status='CANCELLED'))
);
CREATE TABLE po_lines (
 tenant_id uuid NOT NULL, order_id uuid NOT NULL, version integer NOT NULL, position integer NOT NULL CHECK(position BETWEEN 1 AND 50),
 variant_id uuid NOT NULL, sku text NOT NULL, label text NOT NULL, unit text NOT NULL, scale integer NOT NULL CHECK(scale BETWEEN 0 AND 8),
 quantity numeric(24,8) NOT NULL CHECK(quantity>0 AND quantity<>'NaN' AND quantity=trunc(quantity,scale)),
 cancelled numeric(24,8) NOT NULL CHECK(cancelled BETWEEN 0 AND quantity AND cancelled=trunc(cancelled,scale)),
 unit_cost_minor bigint NOT NULL CHECK(unit_cost_minor>=0), tax_minor bigint NOT NULL CHECK(tax_minor>=0),
 tax_note text NOT NULL, total_minor bigint NOT NULL CHECK(total_minor>=tax_minor),
 PRIMARY KEY(tenant_id,order_id,version,position), UNIQUE(tenant_id,order_id,version,variant_id),
 FOREIGN KEY(tenant_id,order_id,version) REFERENCES po_versions(tenant_id,order_id,version) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE FUNCTION po_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Purchase order history is immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER po_version_history BEFORE UPDATE OR DELETE ON po_versions FOR EACH ROW EXECUTE FUNCTION po_history_immutable();
CREATE TRIGGER po_line_history BEFORE UPDATE OR DELETE ON po_lines FOR EACH ROW EXECUTE FUNCTION po_history_immutable();
COMMIT;
