BEGIN;

CREATE TABLE po_cartons (
 tenant_id uuid NOT NULL, order_id uuid NOT NULL, id uuid NOT NULL,
 branch_id uuid NOT NULL, supplier_id uuid NOT NULL,
 code text NOT NULL CHECK (code ~ '^AMB-[0-9A-F]{20}$'),
 supplier_ref text CHECK (supplier_ref ~ '^[!-~]{1,48}$' AND supplier_ref = upper(supplier_ref)),
 PRIMARY KEY (tenant_id,order_id,id),
 UNIQUE (tenant_id,code), UNIQUE (tenant_id,supplier_id,supplier_ref),
 CONSTRAINT po_carton_destination FOREIGN KEY (tenant_id,order_id,branch_id,supplier_id)
   REFERENCES purchase_orders(tenant_id,id,branch_id,supplier_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE po_carton_lines (
 tenant_id uuid NOT NULL, order_id uuid NOT NULL, version integer NOT NULL, carton_id uuid NOT NULL,
 position integer NOT NULL CHECK (position BETWEEN 1 AND 50), variant_id uuid NOT NULL,
 quantity numeric(24,8) NOT NULL CHECK (quantity > 0 AND quantity <> 'NaN'),
 PRIMARY KEY (tenant_id,order_id,version,carton_id,variant_id),
 CONSTRAINT po_carton_identity FOREIGN KEY (tenant_id,order_id,carton_id)
   REFERENCES po_cartons(tenant_id,order_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT po_carton_item FOREIGN KEY (tenant_id,order_id,version,variant_id)
   REFERENCES po_lines(tenant_id,order_id,version,variant_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE po_carton_prints (
 tenant_id uuid NOT NULL, order_id uuid NOT NULL, version integer NOT NULL, carton_id uuid NOT NULL,
 id uuid NOT NULL, member_id uuid NOT NULL, user_id uuid NOT NULL, command_key text NOT NULL,
 fingerprint text NOT NULL, method text NOT NULL CHECK (method IN ('PRINT','REPRINT')),
 reason text NOT NULL CHECK ((method='PRINT' AND reason='') OR (method='REPRINT' AND length(trim(reason)) BETWEEN 1 AND 240)),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,member_id,command_key),
 CONSTRAINT po_print_carton FOREIGN KEY (tenant_id,order_id,carton_id)
   REFERENCES po_cartons(tenant_id,order_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT po_print_version FOREIGN KEY (tenant_id,order_id,version)
   REFERENCES po_versions(tenant_id,order_id,version) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT po_print_member FOREIGN KEY (tenant_id,member_id,user_id)
   REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX po_print_history ON po_carton_prints(tenant_id,order_id,carton_id,version);

CREATE TRIGGER po_carton_history BEFORE UPDATE OR DELETE ON po_cartons FOR EACH ROW EXECUTE FUNCTION po_history_immutable();
CREATE TRIGGER po_carton_line_history BEFORE UPDATE OR DELETE ON po_carton_lines FOR EACH ROW EXECUTE FUNCTION po_history_immutable();
CREATE TRIGGER po_print_immutable BEFORE UPDATE OR DELETE ON po_carton_prints FOR EACH ROW EXECUTE FUNCTION po_history_immutable();
COMMIT;
