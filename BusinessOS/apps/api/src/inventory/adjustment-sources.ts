import type { Binding,Kind,Original,Row,Session,Source } from "./adjustment-model.js";
import { scopeValues,effects,mismatch } from "./adjustment-model.js";
import { amount,decimal,scaled } from "./model.js";
import type { Unit } from "./model.js";
import { movement } from "./queries.js";
import { conflict } from "../catalog-products/model.js";

export async function lots({tx,tenant}:Session,p:Binding,id?:string,after?:string,limit=101){
  const {rows}=await tx.query<{id:string;intakeAdjustmentId:string;unit:string;condition:string;received:string;
    remaining:string;receivedAt:Date;reference:string;version:number}>(`SELECT l.id,l.intake_adjustment_id AS "intakeAdjustmentId",
    l.unit,l.condition,trim_scale(a.quantity)::text AS received,trim_scale(sum(e.signed_quarantine))::text AS remaining,
    l.received_at AS "receivedAt",a.reference,a.version FROM quarantine_lots l
    JOIN adjustments a ON a.tenant_id=l.tenant_id AND a.id=l.intake_adjustment_id
    JOIN adjustment_entries e ON e.tenant_id=l.tenant_id AND e.quarantine_id=l.id
    WHERE l.tenant_id=$1 AND l.branch_id=$2 AND l.location_id=$3 AND l.variant_id=$4
      AND ($5::uuid IS NULL OR l.id=$5)
      AND ($6::uuid IS NULL OR (l.received_at,l.id)<(SELECT received_at,id FROM quarantine_lots WHERE tenant_id=$1 AND id=$6))
    GROUP BY l.tenant_id,l.id,a.quantity,a.reference,a.version ORDER BY l.received_at DESC,l.id DESC LIMIT $7`,
  [...scopeValues(tenant,p),id,after,limit]);
  return rows;
}

export async function sources({tx,tenant}:Session,p:Binding,config:Unit,kind:Kind,after?:string,limit=101,target?:string,own?:string){
  const args=[...scopeValues(tenant,p),after,limit,target,own];
  if(kind==="DAMAGED_INBOUND"){
    const used=await tx.query<{source_ref:string}>(`SELECT source_ref FROM adjustments WHERE tenant_id=$1
      AND source_type='INSPECTED_LINE' AND status IN ('PENDING','POSTED') AND id IS DISTINCT FROM $2`,[tenant,own]);
    const unavailable=new Set(used.rows.map(r=>r.source_ref));
    const receipts=await tx.query<Binding["inspected"][number]>(`SELECT d.id, 'GRN/'||upper(d.id::text) AS reference,
      trim_scale(d.quantity)::text AS quantity,l.unit,d.condition AS reason
      FROM receipt_dispositions d JOIN receipt_lines l ON l.tenant_id=d.tenant_id AND l.id=d.line_id
      WHERE d.tenant_id=$1 AND d.branch_id=$2 AND d.location_id=$3 AND d.variant_id=$4
        AND ($5::uuid IS NULL OR d.id>$5) AND ($7::uuid IS NULL OR d.id=$7)
        AND NOT EXISTS (SELECT 1 FROM adjustments a WHERE a.tenant_id=d.tenant_id AND a.source_type='INSPECTED_LINE'
          AND a.source_ref=d.id::text AND a.status IN ('PENDING','POSTED') AND a.id IS DISTINCT FROM $8)
      ORDER BY d.id LIMIT $6`,args);
    return [...p.inspected,...receipts.rows].filter(i=>i.unit===config.unit && !unavailable.has(i.id) && (!target || target===i.id) && (!after || i.id>after))
      .sort((a,b)=>a.id<b.id?-1:1).slice(0,limit).map(i=>({id:i.id,type:"INSPECTED_LINE" as const,
        reference:i.reference,quantity:decimal(amount(i.quantity,config.scale)),unit:i.unit,reasonCode:i.reason,version:p.version}));
  }
  if(kind==="WRITE_OFF"){
    return (await tx.query<Source>(`SELECT l.id,'QUARANTINE' AS type,a.reference,trim_scale(a.quantity)::text AS quantity,
      a.unit,'UNUSABLE' AS "reasonCode",a.version FROM quarantine_lots l
      JOIN adjustments a ON a.tenant_id=l.tenant_id AND a.id=l.intake_adjustment_id
      WHERE l.tenant_id=$1 AND l.branch_id=$2 AND l.location_id=$3 AND l.variant_id=$4 AND ($5::uuid IS NULL OR l.id>$5)
      AND ($7::uuid IS NULL OR l.id=$7)
      AND a.quantity=(SELECT sum(signed_quarantine) FROM adjustment_entries WHERE tenant_id=l.tenant_id AND quarantine_id=l.id)
      AND NOT EXISTS(SELECT 1 FROM adjustments w WHERE w.tenant_id=l.tenant_id AND w.quarantine_id=l.id
        AND w.status IN ('PENDING','POSTED') AND w.id IS DISTINCT FROM $8)
      ORDER BY l.id LIMIT $6`,args)).rows;
  }
  return (await tx.query<Source>(`SELECT id,type,reference,quantity,unit,'ENTRY_ERROR' AS "reasonCode",version FROM (
    SELECT m.id,'MOVEMENT' AS type,m.reference,trim_scale(abs(m.signed_quantity))::text AS quantity,m.unit,m.version
      FROM stock_movements m WHERE m.tenant_id=$1 AND m.branch_id=$2 AND m.location_id=$3 AND m.variant_id=$4
      AND m.source_type='MANUAL' AND m.operation<>'ADJUSTMENT' AND m.reference NOT LIKE 'ADJ/%' AND m.reference NOT LIKE 'TRF/%' AND m.reference NOT LIKE 'GRN/%'
      AND NOT EXISTS (SELECT 1 FROM stock_count_lines c WHERE c.tenant_id=m.tenant_id AND c.movement_id=m.id)
      AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.tenant_id=m.tenant_id AND r.reverses_id=m.id)
    UNION ALL
    SELECT a.id,'DISPOSITION',a.reference,trim_scale(a.quantity)::text,a.unit,a.version FROM adjustments a
      JOIN adjustment_entries e ON e.tenant_id=a.tenant_id AND e.adjustment_id=a.id
      WHERE a.tenant_id=$1 AND a.branch_id=$2 AND a.location_id=$3 AND a.variant_id=$4 AND a.status='POSTED'
      AND a.reference NOT LIKE 'GRN/%' AND a.kind<>'CORRECTION' AND (a.kind<>'QUARANTINE' OR a.id=ANY($9::uuid[]))
      AND NOT EXISTS (SELECT 1 FROM adjustment_entries r WHERE r.tenant_id=e.tenant_id AND r.quarantine_id=e.quarantine_id
        AND r.position_sequence>e.position_sequence)
      AND NOT EXISTS (SELECT 1 FROM adjustments w WHERE w.tenant_id=e.tenant_id AND w.quarantine_id=e.quarantine_id AND w.status='PENDING')
  ) s WHERE ($5::uuid IS NULL OR s.id>$5) AND ($7::uuid IS NULL OR s.id=$7)
    AND NOT EXISTS (SELECT 1 FROM adjustments x WHERE x.tenant_id=$1 AND x.source_type=s.type AND x.source_ref=s.id::text
      AND x.status IN ('PENDING','POSTED') AND x.id IS DISTINCT FROM $8)
    ORDER BY s.id LIMIT $6`,[...args,p.verifiedErrors])).rows;
}

export async function effect(ctx:Session,row:Row){
  const original=row.original_adjustment_id ? (await ctx.tx.query<Original>(
    "SELECT * FROM adjustment_entries WHERE tenant_id=$1 AND adjustment_id=$2",
  [ctx.tenant,row.original_adjustment_id])).rows[0] : undefined;
  const manual=row.original_movement_id ? await movement(ctx.tx,ctx.tenant,row.original_movement_id) : undefined;
  if(row.original_adjustment_id && !original) return mismatch();
  return {original,effect:effects(row.kind,row.quantity,original,manual?.signedQuantity)};
}

export async function recheck(ctx:Session,p:Binding,row:Row,config:Unit){
  if(row.unit!==config.unit || row.scale!==config.scale) return mismatch();
  if(row.kind==="QUARANTINE") return;
  const [source]=await sources(ctx,p,config,row.kind,undefined,1,row.source_ref,row.id);
  if(!source || source.type!==row.source_type || source.reasonCode!==row.reason_code || source.unit!==row.unit
    || source.reference!==row.reference || scaled(source.quantity)!==scaled(row.quantity)){
    conflict("SOURCE_ALREADY_USED","The source is no longer eligible. Review its history.");
  }
}
