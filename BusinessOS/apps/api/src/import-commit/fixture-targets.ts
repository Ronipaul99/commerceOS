import type { OpeningTarget } from "../inventory/openings.js";
import { randomUUID } from "node:crypto";
import type { AuditCapture } from "../audit-history/capture.js";
import type { Kind } from "../imports/input.js";
import type { ImportAuthority } from "../imports/validation.js";
import type { ImportFixturePolicy } from "../imports/service.js";
import { seal } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";
import { CommitRejected } from "./model.js";
import type { Draft, Receipt } from "./model.js";

type Entity = { id: string; kind: Kind; namespace: string; normal_key: string; unit: string | null;
  quantity_scale: number | null; referenced: boolean; archived: boolean };
type Opening = { id: string; branch_id: string; location_id: string; sku_id: string; unit: string; quantity: string; effective_at: Date; row_number: number };
type Effect = { destination: string; movement: string | null };
const keyFor = (value: string) => value.normalize("NFKC").toUpperCase();
const absent = () => new CommitRejected("IMPORT_POSTING_CONFLICT");

// These owned fixture tables are used only by the isolated workspace composition.
export class FixtureImportTargets {
  constructor(private readonly preview: ImportFixturePolicy, private readonly key: Buffer, private readonly openings: OpeningTarget, private readonly auditHistory?: AuditCapture) {}

  async authority(tx: Sql, scope: { tenantId: string; branchId: string | null }, kind: Kind): Promise<ImportAuthority> {
    const base = await this.preview.readAuthority(tx, scope, kind);
    if (!base) throw new CommitRejected("IMPORT_AUTHORITY_UNAVAILABLE");
    const { rows } = await tx.query<Pick<Entity, "namespace" | "normal_key" | "quantity_scale">>(
      "SELECT namespace,normal_key,quantity_scale FROM fixture_import_entities WHERE tenant_id=$1 AND archived=false AND namespace=$2",
      [scope.tenantId, kind === "CUSTOMERS" || kind === "SUPPLIERS" ? kind : "CATALOG"]);
    const catalog = rows.filter(row => row.namespace === "CATALOG");
    const locations = scope.branchId ? await tx.query<{ id: string }>("SELECT l.id FROM stock_locations l JOIN branches b"
      + " ON b.tenant_id=l.tenant_id AND b.id=l.branch_id WHERE l.tenant_id=$1 AND l.branch_id=$2 AND b.status='ACTIVE'",
    [scope.tenantId, scope.branchId]) : { rows: [] };
    const result = {
      ...base,
      skus: new Set(catalog.map(row => row.normal_key)),
      skuQuantityScales: new Map(catalog.map(row => [row.normal_key, row.quantity_scale!])),
      contactReferences: new Set(rows.filter(row => row.namespace === kind).map(row => row.normal_key)),
      locations: new Set(locations.rows.map(row => row.id).filter(id => base.locations.has(id))),
    };
    return kind === "OPENING_STOCK" ? this.openings.resolve(tx,scope.tenantId,scope.branchId,result) : result;
  }

  async post(tx: Sql, receipt: Receipt, draft: Draft, authority: ImportAuthority): Promise<Effect> {
    if (receipt.kind === "OPENING_STOCK" && authority.binding) return this.openings.post(tx,receipt,draft,authority);
    if (receipt.kind === "OPENING_STOCK") return this.postOpeningStock(tx, receipt, draft);
    const { kind, tenant_id: tenant } = receipt;
    const input = draft.draft, catalog = kind === "PRODUCTS" || kind === "VARIANTS";
    const rawKey = catalog ? input.sku : input.reference;
    if (!rawKey || !input.name) throw new CommitRejected("IMPORT_REFERENCE_REQUIRED");
    const key = keyFor(rawKey);
    const parent = kind === "VARIANTS" ? await this.sku(tx, tenant, keyFor(input.parentSku ?? ""), true) : null;
    const unit = catalog ? parent?.unit ?? input.unit : null;
    const scale = catalog ? parent?.quantity_scale ?? authority.units.get(unit ?? "") : null;
    if (catalog && (!unit || scale == null)) throw absent();
    const id = randomUUID();
    const { rows } = await tx.query("INSERT INTO fixture_import_entities(tenant_id,id,namespace,normal_key,kind,parent_id,unit,quantity_scale,"
      + "details,source_commit_id,source_row) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id",
    [tenant, id, catalog ? "CATALOG" : kind, key, kind, parent?.id ?? null, unit, scale,
      seal(this.key, "fixture-import-entity:" + tenant + ":" + id, {
        name: input.name, description: input.description, email: input.email, phone: input.phone,
        unitPriceMinor: draft.preview.values.unitPriceMinor, currency: draft.preview.values.currency,
      }), receipt.id, draft.preview.rowNumber]);
    if (rows.length !== 1) throw absent();
    return { destination: id, movement: null };
  }

  private async sku(tx: Sql, tenant: string, code: string, parent = false) {
    const { rows: [sku] } = await tx.query<Entity>("SELECT * FROM fixture_import_entities WHERE tenant_id=$1 AND namespace='CATALOG'"
      + " AND normal_key=$2 AND NOT archived FOR SHARE", [tenant, code]);
    if (!sku || !sku.unit || (parent && sku.kind !== "PRODUCTS")) throw absent();
    return sku;
  }

  private async postOpeningStock(tx: Sql, receipt: Receipt, { draft, preview }: Draft): Promise<Effect> {
    const { tenant_id: tenant, branch_id: branch } = receipt;
    if (!branch || !draft.sku || !draft.locationRef || !draft.quantity || !draft.effectiveAt
        || Date.parse(draft.effectiveAt) > +receipt.approved_at) throw absent();
    const cost = preview.values.unitCostMinor;
    if (cost !== undefined && BigInt(cost) > 9223372036854775807n) throw new CommitRejected("IMPORT_COST_OUT_OF_RANGE");
    const sku = await this.sku(tx, tenant, keyFor(draft.sku));
    const position = [tenant, branch, draft.locationRef, sku.id];
    const { rows } = await tx.query("SELECT l.id FROM stock_locations l JOIN branches b ON b.tenant_id=l.tenant_id AND b.id=l.branch_id"
      + " WHERE l.tenant_id=$1 AND l.branch_id=$2 AND l.id=$3 AND b.status='ACTIVE' FOR SHARE OF b,l", position.slice(0, 3));
    if (!rows.length) throw absent();
    const projected = await tx.query("INSERT INTO fixture_stock_balances(tenant_id,branch_id,location_id,sku_id,quantity)"
      + " VALUES($1,$2,$3,$4,$5::numeric) ON CONFLICT DO NOTHING RETURNING sku_id", [...position, draft.quantity]);
    if (!projected.rows.length) throw absent();
    const id = randomUUID();
    const movement = await tx.query("INSERT INTO fixture_opening_movements(tenant_id,branch_id,location_id,sku_id,id,commit_id,row_number,"
      + "kind,quantity,unit,cost_minor,currency,effective_at,actor_membership_id,actor_user_id,reason)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7,'OPENING',$8::numeric,$9,$10,$11,$12,$13,$14,'IMPORT_APPROVED') ON CONFLICT DO NOTHING RETURNING id",
    [...position, id, receipt.id, preview.rowNumber, draft.quantity, sku.unit,
      cost ?? null, cost === undefined ? null : preview.values.currency,
      draft.effectiveAt, receipt.actor_membership_id, receipt.actor_user_id]);
    if (!movement.rows.length) throw absent();
    await this.recordMovement(tx, receipt, branch, id, sku.unit!, "0", draft.quantity, receipt.id);
    return { destination: sku.id, movement: id };
  }

  async reversible(tx: Sql, receipt: Receipt) {
    const ids = [receipt.tenant_id, receipt.id];
    if (receipt.kind !== "OPENING_STOCK") {
      const { rows: [row] } = await tx.query<{ count: number }>("SELECT count(*)::int AS count FROM fixture_import_entities e"
        + " WHERE e.tenant_id=$1 AND e.source_commit_id=$2 AND NOT e.referenced AND NOT e.archived"
        + " AND NOT EXISTS(SELECT 1 FROM fixture_import_entities c WHERE c.tenant_id=e.tenant_id AND c.parent_id=e.id AND NOT c.archived)"
        + " AND NOT EXISTS(SELECT 1 FROM fixture_opening_movements m WHERE m.tenant_id=e.tenant_id AND m.sku_id=e.id)", ids);
      return row?.count === receipt.posted_count;
    }
    const available = await this.openings.reversal(tx,receipt,false);
    if (available !== undefined) return available;
    const { rows: [row] } = await tx.query<{ count: number }>("SELECT count(*)::int AS count FROM fixture_opening_movements m"
      + " JOIN fixture_stock_balances b USING (tenant_id,branch_id,location_id,sku_id)"
      + " WHERE m.tenant_id=$1 AND m.commit_id=$2 AND m.kind='OPENING' AND NOT b.referenced AND b.reserved=0 AND b.quantity=m.quantity", ids);
    return row?.count === receipt.posted_count;
  }

  async reverse(tx: Sql, receipt: Receipt, requestId = receipt.id) {
    const ids = [receipt.tenant_id, receipt.id];
    if (receipt.kind !== "OPENING_STOCK") {
      await tx.query("SELECT id FROM fixture_import_entities WHERE tenant_id=$1 AND source_commit_id=$2 ORDER BY id FOR UPDATE", ids);
      if (!await this.reversible(tx, receipt)) throw new CommitRejected("IMPORT_COMPENSATION_REQUIRED");
      await tx.query("UPDATE fixture_import_entities SET archived=true WHERE tenant_id=$1 AND source_commit_id=$2", ids);
      return;
    }
    const reversed = await this.openings.reversal(tx,receipt,true,requestId);
    if (reversed === false) throw new CommitRejected("IMPORT_COMPENSATION_REQUIRED");
    if (reversed) return;
    const { rows } = await tx.query<Opening>("SELECT m.* FROM fixture_opening_movements m"
      + " JOIN fixture_stock_balances b USING (tenant_id,branch_id,location_id,sku_id)"
      + " WHERE m.tenant_id=$1 AND m.commit_id=$2 AND m.kind='OPENING' ORDER BY m.location_id,m.sku_id FOR UPDATE OF b", ids);
    if (!await this.reversible(tx, receipt)) throw new CommitRejected("IMPORT_COMPENSATION_REQUIRED");
    for (const row of rows) {
      const position = [receipt.tenant_id, row.branch_id, row.location_id, row.sku_id];
      const movementId = randomUUID();
      await tx.query("INSERT INTO fixture_opening_movements(tenant_id,branch_id,location_id,sku_id,id,commit_id,row_number,kind,quantity,"
        + "unit,effective_at,actor_membership_id,actor_user_id,reason,reverses_id)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,'REVERSAL',-($8::numeric),$9,clock_timestamp(),$10,$11,'IMPORT_ERROR',$12)",
      [...position, movementId, receipt.id, row.row_number, row.quantity, row.unit, receipt.actor_membership_id, receipt.actor_user_id, row.id]);
      await tx.query("UPDATE fixture_stock_balances SET quantity=quantity-$5::numeric,version=version+1"
        + " WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 AND sku_id=$4", [...position, row.quantity]);
      await this.recordMovement(tx, receipt, row.branch_id, movementId, row.unit, row.quantity, "0", requestId, row.id);
    }
  }

  private async recordMovement(tx: Sql, receipt: Receipt, branchId: string, resourceId: string, unit: string,
    before: string, after: string, requestId: string, original?: string) {
    await this.auditHistory?.append(tx, { tenantId: receipt.tenant_id, branchId, resourceId, requestId, sourceVersion: 1,
      action: original ? "STOCK_REVERSED" : "STOCK_OPENED", reason: original ? "IMPORT_ERROR" : "IMPORT_APPROVED",
      actor: { kind: "MEMBER", memberId: receipt.actor_membership_id, userId: receipt.actor_user_id },
      related: original ? { kind: "STOCK_MOVEMENT", id: original } : { kind: "IMPORT_COMMIT", id: receipt.id },
      changes: [{ field: "quantity", before, after }, { field: "unit", before: unit, after: unit },
        { field: "movementKind", before: original ? "OPENING" : null, after: original ? "REVERSAL" : "OPENING" }] });
  }

  async publish(tx: Sql, receipt: Receipt, event: "completed" | "reversed") {
    const { rows } = await tx.query("SELECT id FROM fixture_tenant WHERE id=$1", [receipt.tenant_id]);
    if (!rows.length) throw new CommitRejected("IMPORT_OUTBOX_UNAVAILABLE");
    await tx.query("INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,aggregate_id,"
      + "aggregate_version,correlation_id,causation_id,payload,consumer) VALUES($1,$2,$3,$4,1,'IMPORT_COMMIT',$5,$6,$5,$5,$7,'import-commit-audit')",
    [randomUUID(), receipt.tenant_id, receipt.branch_id, "import.commit." + event, receipt.id, receipt.version,
      JSON.stringify({ id: receipt.id, kind: receipt.kind, approvedCount: receipt.approved_count,
        postedCount: receipt.posted_count, reversedCount: receipt.reversed_count })]);
  }
}
