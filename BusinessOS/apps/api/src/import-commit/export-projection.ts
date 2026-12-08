import { unseal } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";

type Entity = { id: string; normal_key: string; kind: "PRODUCTS" | "VARIANTS"; parent_id: string | null;
  unit: string | null; details: Buffer; source_commit_id: string; source_row: number };
type Movement = { id: string; branch_id: string; location_id: string; sku_id: string; kind: "OPENING" | "REVERSAL";
  quantity: string; unit: string; effective_at: Date; reverses_id: string | null; commit_id: string; row_number: number };

export class FixtureExportProjection {
  constructor(private readonly key: Buffer) {}

  async customersExist(tx: Sql, tenant: string, id: string) {
    const { rows } = await tx.query("SELECT 1 FROM fixture_import_entities e JOIN import_commits c"
      + " ON c.tenant_id=e.tenant_id AND c.id=e.source_commit_id WHERE e.tenant_id=$1 AND e.id=$2"
      + " AND e.namespace='CUSTOMERS' AND NOT e.archived AND c.status IN ('COMMITTED','COMMITTED_WITH_EXCLUSIONS')", [tenant, id]);
    return rows.length === 1;
  }

  async entities(tx: Sql, tenant: string, dataset: "CATALOG" | "CUSTOMERS", limit: number) {
    const { rows } = await tx.query<Entity>("SELECT e.id,e.normal_key,e.kind,e.parent_id,e.unit,e.details,e.source_commit_id,e.source_row"
      + " FROM fixture_import_entities e JOIN import_commits c ON c.tenant_id=e.tenant_id AND c.id=e.source_commit_id"
      + " WHERE e.tenant_id=$1 AND e.namespace=$2 AND NOT e.archived AND c.status IN ('COMMITTED','COMMITTED_WITH_EXCLUSIONS')"
      + " ORDER BY e.id LIMIT $3", [tenant, dataset, limit]);
    return rows.map(row => {
      const { name } = unseal<{ name: unknown }>(this.key, "fixture-import-entity:" + tenant + ":" + row.id, row.details);
      if (typeof name !== "string" || !name.length || name.length > 120) throw new Error("Invalid export source name");
      const provenance = { importReceiptId: row.source_commit_id, importRow: row.source_row };
      return dataset === "CUSTOMERS" ? { id: row.id, displayName: name, ...provenance } : {
        id: row.id, sku: row.normal_key, kind: row.kind, parentId: row.parent_id, name, unit: row.unit, ...provenance,
      };
    });
  }

  async stock(tx: Sql, tenant: string, branch: string, limit: number) {
    const { rows } = await tx.query<Movement>("SELECT m.id,m.branch_id,m.location_id,m.sku_id,m.kind,m.quantity::text,"
      + " m.unit,m.effective_at,m.reverses_id,m.commit_id,m.row_number FROM fixture_opening_movements m"
      + " JOIN import_commits c ON c.tenant_id=m.tenant_id AND c.id=m.commit_id WHERE m.tenant_id=$1 AND m.branch_id=$2"
      + " AND c.status IN ('COMMITTED','COMMITTED_WITH_EXCLUSIONS','REVERSED') ORDER BY m.id LIMIT $3", [tenant, branch, limit]);
    return rows.map(row => ({ id: row.id, branchId: row.branch_id, locationId: row.location_id, skuId: row.sku_id, kind: row.kind,
      quantity: row.quantity, unit: row.unit, effectiveAt: row.effective_at.toISOString(), reversesId: row.reverses_id,
      importReceiptId: row.commit_id, importRow: row.row_number }));
  }
}
