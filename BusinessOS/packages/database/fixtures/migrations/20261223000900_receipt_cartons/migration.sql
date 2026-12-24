BEGIN;
CREATE INDEX po_supplier_lookup ON po_cartons(tenant_id,supplier_ref,order_id);

CREATE TABLE receipt_docks (
  tenant_id uuid NOT NULL,
  order_id uuid NOT NULL,
  carton_id uuid NOT NULL,
  version integer NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  command_key text NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,order_id,carton_id),
  UNIQUE (tenant_id,member_id,command_key),
  UNIQUE (tenant_id,order_id,carton_id,version),
  CONSTRAINT receipt_docks_carton FOREIGN KEY (tenant_id,order_id,carton_id) REFERENCES po_cartons(tenant_id,order_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT receipt_docks_member FOREIGN KEY (tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT receipt_docks_destination FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TRIGGER receipt_docks_history BEFORE UPDATE OR DELETE ON receipt_docks FOR EACH ROW EXECUTE FUNCTION po_history_immutable();

CREATE TABLE receipt_dock_lines (
  tenant_id uuid NOT NULL,
  order_id uuid NOT NULL,
  carton_id uuid NOT NULL,
  version integer NOT NULL,
  variant_id uuid NOT NULL,
  quantity numeric(24,8) NOT NULL,
  PRIMARY KEY (tenant_id,order_id,carton_id,variant_id),
  CONSTRAINT receipt_dock_lines_dock FOREIGN KEY (tenant_id,order_id,carton_id,version) REFERENCES receipt_docks(tenant_id,order_id,carton_id,version) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT receipt_dock_lines_item FOREIGN KEY (tenant_id,order_id,version,variant_id) REFERENCES po_lines(tenant_id,order_id,version,variant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK (quantity>0 AND quantity<>'NaN')
);
CREATE TRIGGER receipt_dock_lines_history BEFORE UPDATE OR DELETE ON receipt_dock_lines FOR EACH ROW EXECUTE FUNCTION po_history_immutable();

CREATE TABLE receipt_cartons (
  tenant_id uuid NOT NULL,
  order_id uuid NOT NULL,
  carton_id uuid NOT NULL,
  receipt_id uuid NOT NULL,
  po_version integer NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  source text NOT NULL,
  evidence bytea NOT NULL,
  PRIMARY KEY (tenant_id,carton_id),
  UNIQUE (tenant_id,receipt_id),
  CONSTRAINT receipt_cartons_carton FOREIGN KEY (tenant_id,order_id,carton_id) REFERENCES po_cartons(tenant_id,order_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT receipt_cartons_grn FOREIGN KEY (tenant_id,receipt_id,order_id,po_version,branch_id,location_id) REFERENCES goods_receipts(tenant_id,id,order_id,po_version,branch_id,location_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK (source IN ('SUPPLIER','PLANNED','DOCK'))
);
CREATE TRIGGER receipt_cartons_history BEFORE UPDATE OR DELETE ON receipt_cartons FOR EACH ROW EXECUTE FUNCTION po_history_immutable();

CREATE TABLE receipt_label_actions (
  tenant_id uuid NOT NULL,
  line_id uuid NOT NULL,
  id uuid NOT NULL,
  version integer NOT NULL,
  batch_id uuid,
  action text NOT NULL,
  copies integer NOT NULL,
  code text NOT NULL,
  evidence bytea NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  command_key text NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,line_id,id),
  UNIQUE (tenant_id,member_id,command_key),
  UNIQUE (tenant_id,line_id,version),
  UNIQUE (tenant_id,line_id,batch_id),
  CONSTRAINT receipt_label_actions_member FOREIGN KEY (tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT receipt_label_actions_line FOREIGN KEY (tenant_id,line_id) REFERENCES receipt_lines(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT receipt_label_actions_batch FOREIGN KEY (tenant_id,line_id,batch_id) REFERENCES receipt_label_actions(tenant_id,line_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK (version>0 AND copies BETWEEN 0 AND 500),
  CHECK ((action='CONFIRM')=(batch_id IS NOT NULL)),
  CHECK ((action='FLAG' AND copies=0) OR (action IN ('PRINT','REPRINT','EXISTING') AND copies>0) OR action='CONFIRM')
);
CREATE TRIGGER receipt_label_actions_history BEFORE UPDATE OR DELETE ON receipt_label_actions FOR EACH ROW EXECUTE FUNCTION po_history_immutable();
COMMIT;
