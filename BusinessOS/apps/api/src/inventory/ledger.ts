import { apiTelemetry } from "../observability.js";
import { randomUUID } from "node:crypto";
import { NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { AuditCapture } from "../audit-history/capture.js";
import type { BranchSettingsService } from "../branch-settings/service.js";
import type { CatalogProductsService } from "../catalog-products/service.js";
import { conflict, reject } from "../catalog-products/model.js";
import { requireMatchingFingerprint } from "../http/contract.js";
import { mac, uuid } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";
import { amount, decimal, scaled } from "./model.js";
import type { Command, InventoryFixture, Owner, StockItem } from "./model.js";
import { balances, movement } from "./queries.js";

type Provenance = { commit: string; at: string; cost?: string; currency?: string };
const mismatch = () => conflict("STOCK_MISMATCH","Stock needs review. Contact the workspace owner.");

export class Ledger {
  constructor(readonly products: CatalogProductsService, readonly branches: BranchSettingsService,
    readonly audit: AuditCapture, readonly capture: (tenant: string) => boolean, readonly policy: InventoryFixture) {}

  unit(tenant: string, item: StockItem) {
    const config = this.policy.unitFor(tenant,item.id);
    if (!config || !/^[A-Z][A-Z0-9_-]{0,15}$/.test(config.unit) || !Number.isInteger(config.scale)
        || config.scale < 0 || config.scale > 8 || (item.onePiece && config.scale !== 0)) {
      reject("variantId","A valid stock unit is required for this item.");
    }
    return { unit: config.unit, scale: config.scale };
  }

  async check(tx: Sql, tenant: string, branchId: string, locationId: string, write: boolean) {
    if (!this.policy.enabled(tenant)) throw new NotFoundException();
    const { branch, locations } = await this.branches.onboardingReferences(tx,tenant,branchId,[locationId]);
    if (!branch || locations[0]?.branch_id !== branchId || (write && !locations[0].active)) throw new NotFoundException();
    if ((await tx.query("SELECT 1 FROM fixture_opening_movements WHERE tenant_id=$1 LIMIT 1",[tenant])).rows.length) {
      conflict("STOCK_MISMATCH","Opening stock needs a compatibility review.");
    }
    if (write && (!this.capture(tenant) || !(await tx.query(
      "SELECT id FROM fixture_branch WHERE tenant_id=$1 AND id=$2 FOR SHARE",[tenant,branchId])).rows.length)) {
      throw new ServiceUnavailableException();
    }
  }

  async post(tx: Sql, owner: Owner, input: Command, key: string, requestId: string, source?: Provenance,
    posting?: { id:string; quarantineDebit:bigint; at:Date } | { countLineId:string; at:Date } | { transferEntryId:string; at:Date } | { receiptLineId:string; at:Date }) {
    const { tenantId: tenant, membershipId, userId } = owner;
    const { branchId, locationId, variantId, operation, expectedVersion, reference, reversesId } = input;
    await this.check(tx,tenant,branchId,locationId,true);
    const item = (await this.products.stockItems(tx,tenant,[variantId]))[0];
    if (!item) throw new NotFoundException();
    const type = source ? "IMPORT" : "MANUAL";
    const digest = mac(this.policy.key,"inventory",tenant,type,key).toString("hex");
    const fingerprint = mac(this.policy.key,"stock-input",tenant,membershipId,userId,JSON.stringify([input,source])).toString("hex");
    const prior = (await tx.query<{ id: string; fingerprint: string }>(
      "SELECT id,fingerprint FROM stock_movements WHERE tenant_id=$1 AND key_digest=$2",[tenant,digest])).rows[0];
    if (prior) {
      requireMatchingFingerprint(prior.fingerprint,fingerprint);
      apiTelemetry.signal("inventory.replay","ok");
      return movement(tx,tenant,prior.id);
    }
    if (posting && "receiptLineId" in posting) {
      if (source || reversesId || operation!=="RECEIPT" || reference!=="GRN/"+posting.receiptLineId.toUpperCase())
        throw new NotFoundException();
    } else if (reference.startsWith("GRN/")) reject("reference","Use Goods receipts for purchase deliveries.");
    const transfer=posting && "transferEntryId" in posting?posting:undefined;
    if (transfer) {
      if (source || reversesId || reference!=="TRF/"+transfer.transferEntryId.toUpperCase() ||
          !["ISSUE","RECEIPT"].includes(operation)) throw new NotFoundException();
    } else if (reference.startsWith("TRF/")) reject("reference","Choose a different reference.");
    const disposition=posting && "id" in posting?posting:undefined;
    const count=posting && "countLineId" in posting?posting:undefined;
    if (count) {
      if (source || reversesId || reference!=="COUNT/"+count.countLineId.toUpperCase() ||
        (operation!=="RECEIPT" && operation!=="ISSUE")) throw new NotFoundException();
    } else if (!source && reference.startsWith("COUNT/")) reject("reference","Choose a different reference.");
    if (disposition) {
      if (source || reference!=="ADJ/"+disposition.id.toUpperCase()) throw new NotFoundException();
    } else if (!source && reference.startsWith("ADJ/")) reject("reference","Choose a different reference.");
    if (!item.active) reject("variantId","Choose an active product and variant.");
    const config = this.unit(tenant,item);
    const duplicate = await tx.query("SELECT id FROM stock_movements WHERE tenant_id=$1 AND source_type=$2 AND source_id=$3 AND operation=$4",
      [tenant,type,reference,operation]);
    if (duplicate.rows.length) conflict("DUPLICATE_SOURCE","This document line was already posted. Review history.");
    await tx.query("SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=$2 ORDER BY location_id FOR UPDATE",[tenant,variantId]);
    const positions = await balances(tx,tenant,item,config,posting?.at);
    const before = positions.at(branchId,locationId);
    if (!positions.valid || before.onHand === null || before.available === null || before.version === null) return mismatch();
    if (operation === "OPENING" && before.version) conflict("OPENING_EXISTS","Stock history already exists for this location.");
    let delta: bigint;
    if (reversesId) {
      const old = await movement(tx,tenant,reversesId);
      if (old.reference.startsWith("GRN/")) conflict("ADJUSTMENT_REVIEW_REQUIRED","Review the original goods receipt.");
      if (old.reference.startsWith("TRF/")) conflict("ADJUSTMENT_REVIEW_REQUIRED","Review the original transfer.");
      if (old.variantId !== variantId || old.locationId !== locationId || old.branchId !== branchId
          || old.sourceType !== type || old.operation === "ADJUSTMENT") throw new NotFoundException();
      if ((await tx.query("SELECT id FROM stock_movements WHERE tenant_id=$1 AND reverses_id=$2",[tenant,reversesId])).rows.length) {
        conflict("ALREADY_REVERSED","This entry already has a correction.");
      }
      if ((await tx.query("SELECT 1 FROM stock_count_lines WHERE tenant_id=$1 AND movement_id=$2",[tenant,reversesId])).rows.length)
        conflict("ADJUSTMENT_REVIEW_REQUIRED","Start a new count to review this stock.");
      if (!disposition && !source && ((this.policy.adjustments?.enabled(tenant) &&
        this.policy.adjustments.positions(tenant).some(p=>p.branchId===branchId && p.locationId===locationId && p.variantId===variantId)) ||
        (await tx.query(`SELECT 1 FROM adjustment_entries WHERE tenant_id=$1 AND stock_movement_id=$2
          UNION ALL SELECT 1 FROM adjustments WHERE tenant_id=$1 AND original_movement_id=$2 AND status='PENDING' LIMIT 1`,
        [tenant,reversesId])).rows.length)) {
        conflict("ADJUSTMENT_REVIEW_REQUIRED","Request a reviewed correction from Inventory.");
      }
      delta = -scaled(old.signedQuantity);
    } else {
      delta = amount(input.quantity,config.scale) * (operation === "ISSUE" ? -1n : 1n);
    }
    if (before.version !== expectedVersion) conflict("STOCK_CHANGED","Stock changed. Refresh and review before posting.");
    const after = scaled(before.onHand) + delta;
    if (scaled(before.available) + delta < 0n) conflict("INSUFFICIENT_STOCK","There is not enough available stock.");
    if (item.onePiece && positions.total + (transfer ? 0n : delta) - (disposition?.quarantineDebit ?? 0n) > 100000000n) conflict("ONE_PIECE_LIMIT","This SKU allows one unit across all locations.");
    if (after >= 10n**24n) reject("quantity","The resulting quantity is too large.");
    const id = randomUUID(), version = before.version + 1;
    const correlation = uuid.test(requestId) ? requestId : randomUUID();
    await tx.query(`INSERT INTO stock_movements(tenant_id,id,branch_id,location_id,variant_id,sku_snapshot,unit,scale,
      one_piece,operation,signed_quantity,quantity_after,version,source_type,source_id,reference,reason_code,occurred_at,
      membership_id,user_id,request_id,key_digest,fingerprint,reverses_id,import_id,cost_minor,currency)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15,$16,coalesce($17::timestamptz,clock_timestamp()),
        $18,$19,$20,$21,$22,$23,$24,$25,$26)`,
    [tenant,id,branchId,locationId,variantId,item.sku,config.unit,config.scale,item.onePiece,operation,decimal(delta),
      decimal(after),version,type,reference,reversesId ? "ENTRY_ERROR" : operation,source?.at,membershipId,userId,
      correlation,digest,fingerprint,reversesId,source?.commit,source?.cost,source?.currency]);
    const actions = { OPENING: "STOCK_OPENED", RECEIPT: "STOCK_RECEIVED", ISSUE: "STOCK_ISSUED", ADJUSTMENT: "STOCK_CORRECTED" } as const;
    await this.audit.append(tx,{ tenantId: tenant, branchId, resourceId: id, requestId: correlation, sourceVersion: version,
      action: actions[operation], reason: source ? reversesId ? "IMPORT_ERROR" : "IMPORT_APPROVED" : "CREATED",
      actor: { kind: "MEMBER", memberId: membershipId, userId },
      related: reversesId ? { kind: "STOCK_MOVEMENT", id: reversesId } : source ? { kind: "IMPORT_COMMIT", id: source.commit } : undefined,
      changes: [{ field: "quantity", before: before.onHand, after: decimal(after) },
        { field: "unit", before: config.unit, after: config.unit }, { field: "movementKind", before: null, after: operation }] },true);
    const event = await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,
      aggregate_type,aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
      SELECT $1,tenant_id,branch_id,'inventory.movement_posted',1,'STOCK_POSITION',id,version,$2,$3,$4,'inventory-verification'
      FROM stock_balances WHERE tenant_id=$5 AND last_movement_id=$3 AND version=$6 AND variant_id=$7 AND location_id=$8 RETURNING event_id`,
    [randomUUID(),correlation,id,{ movementId: id, variantId, locationId, operation, signedQuantity: decimal(delta), unit: config.unit },
      tenant,version,variantId,locationId]);
    if (event.rows.length !== 1) return mismatch();
    return movement(tx,tenant,id);
  }
}
