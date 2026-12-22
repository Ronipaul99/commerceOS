import { apiTelemetry } from "../observability.js";
import { NotFoundException } from "@nestjs/common";
import type { Sql } from "../owner-auth/types.js";
import type { Position, Unit, StockItem } from "./model.js";
import { decimal, scaled } from "./model.js";

export const fields = `id,branch_id AS "branchId",location_id AS "locationId",variant_id AS "variantId",
  sku_snapshot AS sku,unit,version,operation,trim_scale(signed_quantity)::text AS "signedQuantity",
  trim_scale(quantity_after)::text AS "quantityAfter",source_type AS "sourceType",reference,
  reason_code AS "reasonCode",reverses_id AS "reversesId",occurred_at AS "occurredAt",posted_at AS "postedAt"`;
export type Movement = Position & { id: string; signedQuantity: string; quantityAfter: string; version: number;
  operation: string; sourceType: string; reference: string; unit: string; postedAt: Date };

export async function movement(tx: Sql, tenant: string, id: string) {
  const row = (await tx.query<Movement>("SELECT " + fields + " FROM stock_movements WHERE tenant_id=$1 AND id=$2", [tenant,id])).rows[0];
  if (!row) throw new NotFoundException();
  return row;
}

type Replay = { location_id: string; branch_id: string; version: number | null; on_hand: string | null;
  total: string | null; reserved: string; allocated: string; matched: boolean };

// Reconstruct every prefix, even for a final balance that happens to match after two errors.
export async function balances(tx: Sql, tenant: string, item: StockItem, config: Unit, at?: Date) {
  const { rows } = await tx.query<Replay>(`WITH steps AS (
    SELECT id,branch_id,location_id,version,quantity_after,unit,scale,one_piece,sku_snapshot,
      sum(signed_quantity) OVER (PARTITION BY location_id ORDER BY version) AS running
    FROM stock_movements WHERE tenant_id=$1 AND variant_id=$2
  ), journal AS (
    SELECT branch_id,location_id,count(*) AS n,max(version) AS last_version,
      bool_and(running=quantity_after AND unit=$3 AND scale=$4 AND one_piece=$5 AND sku_snapshot=$6) AS valid,
      (array_agg(id ORDER BY version DESC))[1] AS last_id,
      (array_agg(running ORDER BY version DESC))[1] AS total
    FROM steps GROUP BY branch_id,location_id
  )
  SELECT branch_id,location_id,b.version,b.on_hand,j.total,
    coalesce(c.reserved,0)::text AS reserved,coalesce(c.allocated,0)::text AS allocated,
    coalesce(j.valid AND j.n=j.last_version AND j.n=b.version AND b.last_movement_id=j.last_id
      AND b.unit=$3 AND b.scale=$4 AND j.total=b.on_hand
      AND coalesce(c.units_valid,true) AND b.on_hand>=coalesce(c.reserved,0)+coalesce(c.allocated,0),false) AS matched
  FROM journal j FULL JOIN (SELECT * FROM stock_balances WHERE tenant_id=$1 AND variant_id=$2) b
  USING(branch_id,location_id)
  FULL JOIN (
    SELECT branch_id,location_id,bool_and(unit=$3 AND scale=$4) AS units_valid,
      sum(quantity) FILTER (WHERE state='ACTIVE') AS reserved,
      sum(quantity) FILTER (WHERE state='CONSUMED') AS allocated
    FROM reservations WHERE tenant_id=$1 AND variant_id=$2
      AND (state='CONSUMED' OR (state='ACTIVE' AND expires_at>coalesce($7::timestamptz,statement_timestamp())))
    GROUP BY branch_id,location_id
  ) c USING(branch_id,location_id)`,[tenant,item.id,config.unit,config.scale,item.onePiece,item.sku,at]);
  // Replay non-sellable legs separately. A quarantine-only position need not have a sellable balance.
  const restrictions = await tx.query<{location_id:string; damage:string; quarantine:string; sequence:number; valid:boolean}>(`
    WITH entries AS (
      SELECT e.*,sum(signed_quarantine) OVER (PARTITION BY quarantine_id ORDER BY position_sequence) AS running
      FROM adjustment_entries e WHERE tenant_id=$1 AND variant_id=$2
    ), lots AS (
      SELECT location_id,sum(signed_quarantine) AS q,max(position_sequence)::int AS sequence,
        bool_and(unit=$3 AND scale=$4 AND (quarantine_id IS NULL OR running>=0)) AND max(position_sequence)=count(*) AS valid
      FROM entries GROUP BY location_id
    ), pending AS (
      SELECT location_id,sum(quantity) AS d,bool_and(unit=$3 AND scale=$4) AS ok FROM adjustments
      WHERE tenant_id=$1 AND variant_id=$2 AND kind='QUARANTINE' AND status='PENDING' GROUP BY location_id
    )
    SELECT location_id,coalesce(d,0)::text AS damage,coalesce(q,0)::text AS quarantine,
      coalesce(sequence,0) AS sequence,coalesce(valid,true) AND coalesce(ok,true) AS valid
    FROM lots FULL JOIN pending USING(location_id)`,[tenant,item.id,config.unit,config.scale]);
  const controls = new Map(restrictions.rows.map(r=>[r.location_id,r]));
  // Picked goods remain on hand. Transit and segregated arrivals remain in one-piece custody.
  const custody = await tx.query<{location_id:string;picked:string;outside:string;valid:boolean}>(`
    SELECT h.source_location_id AS location_id,
      coalesce(sum(l.requested) FILTER(WHERE h.state='PICKED'),0)::text picked,
      coalesce(sum(coalesce(r.sent,0)-coalesce(r.accepted,0)) FILTER(WHERE h.state IN ('IN_TRANSIT','EXCEPTION','RECEIVED')),0)::text outside,
      bool_and(l.unit=$3 AND l.scale=$4 AND l.one_piece=$5 AND l.sku_snapshot=$6) AS valid
    FROM transfer_lines l JOIN stock_transfers h ON h.tenant_id=l.tenant_id AND h.id=l.transfer_id
    LEFT JOIN LATERAL (SELECT sum(quantity) FILTER(WHERE kind='OUT') sent,
        sum(quantity) FILTER(WHERE kind='ACCEPTED') accepted FROM transfer_entries
      WHERE tenant_id=l.tenant_id AND line_id=l.id ) r ON true
    WHERE l.tenant_id=$1 AND l.variant_id=$2 AND h.state IN ('PICKED','IN_TRANSIT','EXCEPTION','RECEIVED')
    GROUP BY h.source_location_id`,[tenant,item.id,config.unit,config.scale,item.onePiece,item.sku]);
  const picks = new Map(custody.rows.map(c=>[c.location_id,scaled(c.picked)]));
  // A physically isolated unique item remains in custody until its intake posts.
  const isolated = item.onePiece ? (await tx.query<{qty:string}>(`SELECT coalesce(sum(d.quantity),0)::text AS qty
    FROM receipt_dispositions d WHERE d.tenant_id=$1 AND d.variant_id=$2 AND NOT EXISTS
    (SELECT 1 FROM adjustments a WHERE a.tenant_id=d.tenant_id AND a.source_type='INSPECTED_LINE'
      AND a.source_ref=d.id::text AND a.status='POSTED')`,[tenant,item.id])).rows[0]!.qty : "0";
  const total = scaled(isolated) + custody.rows.reduce((sum,c)=>sum+scaled(c.outside),0n) + rows.reduce((sum,row) => sum + scaled(row.on_hand ?? "0"),0n)
    + restrictions.rows.reduce((sum,row)=>sum+scaled(row.quarantine),0n);
  const reconciled = custody.rows.every(c=>c.valid && (scaled(c.picked)===0n || rows.some(r=>r.location_id===c.location_id))) && rows.every(r => r.matched && scaled(r.on_hand ?? "0")>=scaled(r.reserved)+scaled(r.allocated)
    +scaled(controls.get(r.location_id)?.damage ?? "0")+(picks.get(r.location_id)??0n))
    && restrictions.rows.every(r=>r.valid && (scaled(r.damage)===0n || rows.some(b=>b.location_id===r.location_id)))
    && (!item.onePiece || total <= 100000000n);
  // A successful replay alone cannot close an operator investigation.
  const heldLocations=(await tx.query<{location_id:string}>(`SELECT location_id FROM stock_monitors
    WHERE tenant_id=$1 AND variant_id=$2 AND state IN ('OPEN','INVESTIGATING')`,[tenant,item.id])).rows;
  const valid=reconciled && !heldLocations.length;
  if (!valid) apiTelemetry.signal("inventory.mismatch","error");
  function inspect(branchId:string,locationId:string){
    const row=rows.find(r=>r.branch_id===branchId&&r.location_id===locationId);
    const control=controls.get(locationId);
    const onHand=row?row.on_hand===null?null:decimal(scaled(row.on_hand)):"0";
    const journal=row?row.total===null?null:decimal(scaled(row.total)):"0";
    const reserved=scaled(row?.reserved??"0");
    const allocated=scaled(row?.allocated??"0")+scaled(control?.damage??"0")+(picks.get(locationId)??0n);
    const reason=onHand===null?"MISSING_BALANCE":journal===null?"MISSING_JOURNAL":onHand!==journal?"QUANTITY":
      scaled(onHand)<reserved+allocated?"COMMITMENTS":row&&!row.matched?"JOURNAL_CHAIN":
      control&&!control.valid?"QUARANTINE":item.onePiece&&total>100000000n?"ONE_PIECE":
      !reconciled?"SKU_REVIEW":null;
    return {onHand,journal,reserved:decimal(reserved),allocated:decimal(allocated),reason,
      available:reason||onHand===null?null:decimal(scaled(onHand)-reserved-allocated)};
  }
  return { total, valid, controls, picks, inspect, at(branchId: string, locationId: string) {
    const row = rows.find(r => r.branch_id === branchId && r.location_id === locationId);
    const onHand = !row ? "0" : row.on_hand === null ? null : decimal(scaled(row.on_hand));
    const held = scaled(row?.reserved ?? "0"), allocated = (picks.get(locationId)??0n)+scaled(row?.allocated ?? "0")+scaled(controls.get(locationId)?.damage ?? "0");
    return { branchId, locationId, variantId: item.id, sku: item.sku, ...config,
      status: !valid ? "MISMATCH" : row ? "MATCHED" : "EMPTY", version: valid ? row?.version ?? 0 : null,
      journalTotal: !row ? "0" : row.total === null ? null : decimal(scaled(row.total)),
      onHand, reserved: valid ? decimal(held) : null, allocated: valid ? decimal(allocated) : null,
      available: valid && onHand !== null ? decimal(scaled(onHand)-held-allocated) : null };
  } };
}
