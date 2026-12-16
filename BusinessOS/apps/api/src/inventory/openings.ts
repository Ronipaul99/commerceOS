import { HttpException } from "@nestjs/common";
import type { Sql } from "../owner-auth/types.js";
import { mac } from "../owner-auth/crypto.js";
import type { ImportAuthority } from "../imports/validation.js";
import { CommitRejected } from "../import-commit/model.js";
import type { Draft, Receipt } from "../import-commit/model.js";
import type { Ledger } from "./ledger.js";

const unavailable = () => new CommitRejected("IMPORT_AUTHORITY_UNAVAILABLE");
const conflict = () => new CommitRejected("IMPORT_POSTING_CONFLICT");
const actor = (row: Receipt) => ({ tenantId: row.tenant_id, membershipId: row.actor_membership_id, userId: row.actor_user_id });

export class OpeningTarget {
  constructor(private readonly ledger?: Ledger) {}

  async resolve(tx: Sql, tenant: string, branch: string | null, base: ImportAuthority): Promise<ImportAuthority> {
    const ledger = this.ledger;
    if (!ledger?.policy.enabled(tenant)) {
      if ((await tx.query("SELECT id FROM stock_movements WHERE tenant_id=$1 LIMIT 1",[tenant])).rows.length) throw unavailable();
      return base;
    }
    if (!branch || (await tx.query("SELECT id FROM fixture_opening_movements WHERE tenant_id=$1 LIMIT 1",[tenant])).rows.length) throw unavailable();
    const skus = new Map<string,number>(), bindings = new Map<string,string>(), ids = new Map<string,string>();
    for (const item of await ledger.products.stockItems(tx,tenant,null)) {
      if (!item.active || !ledger.policy.unitFor(tenant,item.id)) continue;
      const config = ledger.unit(tenant,item);
      skus.set(item.sku,config.scale);
      ids.set(item.sku,item.id);
      bindings.set(item.sku,JSON.stringify([item.id,config,item.onePiece]));
    }
    return { ...base, skus: new Set(skus.keys()), skuQuantityScales: skus, inventoryIds: ids,
      binding: (sku,location) => mac(ledger.policy.key,"inventory-v1",tenant,branch,location,bindings.get(sku) ?? "").toString("hex") };
  }

  async post(tx: Sql, receipt: Receipt, { draft,preview }: Draft, authority: ImportAuthority) {
    const ledger = this.ledger;
    const variantId = authority.inventoryIds?.get(draft.sku!.normalize("NFKC").toUpperCase());
    if (!ledger || !receipt.branch_id || !variantId || !draft.locationRef || !draft.effectiveAt || !draft.quantity
        || Date.parse(draft.effectiveAt) > +receipt.approved_at) throw conflict();
    const cost = preview.values.unitCostMinor;
    if (cost && BigInt(cost) > 9223372036854775807n) throw new CommitRejected("IMPORT_COST_OUT_OF_RANGE");
    const reference = receipt.id + "/" + preview.rowNumber;
    try {
      const movement = await ledger.post(tx,actor(receipt),{ branchId: receipt.branch_id, locationId: draft.locationRef,
        variantId, reference, expectedVersion: 0, operation: "OPENING", quantity: draft.quantity },reference,receipt.id,
      { commit: receipt.id, at: draft.effectiveAt, cost, currency: preview.values.currency });
      return { destination: variantId, movement: movement.id };
    } catch (error) {
      if (error instanceof HttpException && error.getStatus()<500) throw conflict();
      throw error;
    }
  }

  // The persisted commit link determines ownership even after a flag change.
  async reversal(tx: Sql, receipt: Receipt, execute: boolean, requestId = receipt.id) {
    const tenant = receipt.tenant_id;
    const { rows } = await tx.query<{ id: string; variant_id: string; location_id: string; reference: string; unused: boolean }>(
      `SELECT m.id,m.variant_id,m.location_id,m.reference,(b.version=1 AND b.last_movement_id=m.id AND b.on_hand=m.signed_quantity
        AND NOT EXISTS (SELECT 1 FROM adjustments a WHERE a.tenant_id=m.tenant_id
          AND a.variant_id=m.variant_id AND a.location_id=m.location_id AND a.status IN ('PENDING','POSTED'))
        AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.tenant_id=m.tenant_id
          AND r.variant_id=m.variant_id AND r.location_id=m.location_id)) AS unused
       FROM stock_movements m LEFT JOIN stock_balances b USING(tenant_id,branch_id,location_id,variant_id)
       WHERE m.tenant_id=$1 AND m.import_id=$2 AND m.operation='OPENING' ORDER BY m.location_id,m.variant_id`,[tenant,receipt.id]);
    if (!rows.length) return undefined;
    const branchId = receipt.branch_id, ledger = this.ledger;
    if (!branchId || !ledger?.policy.enabled(tenant) || rows.length !== receipt.posted_count || rows.some(row=>!row.unused)) return false;
    if (execute) {
      for (const row of rows) {
        await ledger.post(tx,actor(receipt),{ branchId, locationId:row.location_id, variantId:row.variant_id,
          operation:"ADJUSTMENT", reversesId:row.id, expectedVersion:1, reference:row.reference },
        "reverse/"+row.reference,requestId,{ commit:receipt.id,at:new Date().toISOString() });
      }
    }
    return true;
  }
}
