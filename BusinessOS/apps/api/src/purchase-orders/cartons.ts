import { randomBytes, randomUUID } from "node:crypto";
import type { Sql } from "../owner-auth/types.js";
import { amount, decimal, scaled } from "../inventory/model.js";
import { conflict, id, record, reject, remaining } from "./model.js";
import type { Line, Status } from "./model.js";

type Content = { variantId:string; quantity:string };
type Box = { cartonId:string; code:string; supplierRef?:string; lines:Content[]; printCount:number };
type Context = { tx:Sql; tenantId:string };
type Order = { id:string; version:number; currentVersion:number; status:Status; branchId:string; supplierId:string };

export async function boxes({tx,tenantId}:Context, order:Pick<Order,"id"|"version">) {
  const result=await tx.query<Omit<Box,"supplierRef"> & {supplierRef:string|null}>(`SELECT c.id AS "cartonId",c.code,c.supplier_ref AS "supplierRef",
    jsonb_agg(jsonb_build_object('variantId',l.variant_id,'quantity',trim_scale(l.quantity)::text) ORDER BY l.variant_id) AS lines,
    (SELECT count(*)::int FROM po_carton_prints p WHERE p.tenant_id=c.tenant_id AND p.order_id=c.order_id
      AND p.carton_id=c.id AND p.version<=$3) AS "printCount"
    FROM po_carton_lines l JOIN po_cartons c ON c.tenant_id=l.tenant_id AND c.order_id=l.order_id AND c.id=l.carton_id
    WHERE l.tenant_id=$1 AND l.order_id=$2 AND l.version=$3 GROUP BY c.tenant_id,c.order_id,c.id ORDER BY min(l.position)`,
    [tenantId,order.id,order.version]);
  return result.rows.map(({supplierRef,...box}):Box=>supplierRef?{...box,supplierRef}:box);
}

export function newCarton() {
  return {cartonId:randomUUID(),code:"AMB-"+randomBytes(10).toString("hex").toUpperCase()};
}

// Attributed receipts close only the physical box. Never infer attribution from quantity.
export async function availability(ctx:Context,orderId:string,plan:Box[],free:Map<string,bigint>) {
  const {rows}=await ctx.tx.query<{variant_id:string;carton_id:string|null}>(`SELECT DISTINCT r.variant_id,c.carton_id
    FROM receipt_lines r LEFT JOIN receipt_cartons c ON c.tenant_id=r.tenant_id AND c.receipt_id=r.receipt_id
    WHERE r.tenant_id=$1 AND r.order_id=$2`,[ctx.tenantId,orderId]);
  const claimed=new Set(rows.map(r=>r.carton_id));
  const uncertain=new Set(rows.filter(r=>!r.carton_id).map(r=>r.variant_id));
  for(const box of plan) if(!claimed.has(box.cartonId)) for(const item of box.lines)
    free.set(item.variantId,(free.get(item.variantId)??0n)-scaled(item.quantity));
  return {claimed,free,blocked:(box:Box)=>box.lines.some(l=>uncertain.has(l.variantId)||free.get(l.variantId)!<0n)};
}

export async function cartonView(ctx:Context, order:Order, lines:Line[], received:Map<string,bigint>) {
  const plan=await boxes(ctx,order);
  if (!plan.length) return [];
  const active=(await ctx.tx.query(`SELECT 1 FROM supplier_branches l JOIN branches b ON b.tenant_id=l.tenant_id AND b.id=l.branch_id
    JOIN suppliers s ON s.tenant_id=l.tenant_id AND s.id=l.supplier_id WHERE l.tenant_id=$1 AND b.id=$2 AND s.id=$3
    AND b.status='ACTIVE' AND s.status='ACTIVE' FOR SHARE OF b,s,l`,[ctx.tenantId,order.branchId,order.supplierId])).rows.length;
  const {claimed,blocked}=await availability(ctx,order.id,plan,
    new Map(lines.map(l=>[l.variantId,scaled(remaining(l))-(received.get(l.variantId)??0n)])));
  return plan.map(box=>({...box,eligibility:
    order.version!==order.currentVersion?"HISTORICAL":
    claimed.has(box.cartonId)||order.status==="CLOSED"||order.status==="CANCELLED"?"CLOSED":
    !active?"UNAVAILABLE":order.status==="DRAFT"?"DRAFT":
    blocked(box)?"RECONCILE":"READY"}));
}

function sameContents(box:Box, contents:Content[], before:Line[], after:Line[]) {
  return box.lines.length===contents.length && contents.every(item=>{
    const old=before.find(l=>l.variantId===item.variantId);
    const current=after.find(l=>l.variantId===item.variantId);
    return old && current && old.unit===current.unit && old.scale===current.scale &&
      box.lines.some(l=>l.variantId===item.variantId && l.quantity===item.quantity);
  });
}

export function planCartons(input:unknown, lines:Line[], prior:Box[], previous:Line[]) {
  const implicit=input===undefined;
  const requested=implicit?prior.map(({cartonId,supplierRef,lines})=>({cartonId,...(supplierRef?{supplierRef}:{}),lines})):input;
  if (!Array.isArray(requested)||requested.length>50) reject("cartons");
  const free=new Map(lines.map(l=>[l.variantId,scaled(remaining(l))]));
  const refs=new Set<string>(),used=new Set<string>();
  return requested.map(value=>{
    const raw=record(value,["lines",...(value?.cartonId!==undefined?["cartonId"]:[]),
      ...(value?.supplierRef!==undefined?["supplierRef"]:[])]);
    const old=raw.cartonId===undefined?undefined:prior.find(b=>b.cartonId===id(raw.cartonId));
    if (raw.cartonId!==undefined && (!old || used.has(old.cartonId))) reject("carton identity");
    if (old) used.add(old.cartonId);
    let supplierRef:string|undefined;
    if (raw.supplierRef!==undefined) {
      if (typeof raw.supplierRef!=="string"||!/^[!-~]{1,48}$/.test(raw.supplierRef)) reject("supplier reference");
      supplierRef=raw.supplierRef.toUpperCase();
      if (refs.has(supplierRef)) reject("duplicate supplier reference");
      refs.add(supplierRef);
    }
    if (!Array.isArray(raw.lines)||!raw.lines.length||raw.lines.length>50) reject("carton lines");
    const assigned=new Set<string>();
    const contents=raw.lines.map(entry=>{
      const data=record(entry,["variantId","quantity"]);
      const variantId=id(data.variantId);
      const item=lines.find(l=>l.variantId===variantId);
      if (!item || assigned.has(variantId)) reject("carton item");
      assigned.add(variantId);
      const qty=amount(data.quantity,item.scale);
      const left=free.get(variantId)!-qty;
      if (left<0n) reject("carton quantity exceeds order");
      free.set(variantId,left);
      return {variantId,quantity:decimal(qty)};
    });
    if (old && old.supplierRef===supplierRef && sameContents(old,contents,previous,lines)) return old;
    if (implicit) conflict("Review changed carton assignments before saving.");
    return {...newCarton(),
      ...(supplierRef?{supplierRef}:{}),lines:contents,printCount:0};
  });
}

export async function saveCartons({tx,tenantId}:Context,order:string,version:number,plan:Box[],prior:Box[]) {
  if (!plan.length) return;
  const fresh=plan.filter(box=>!prior.some(old=>old.cartonId===box.cartonId));
  if (fresh.length) {
    const result=await tx.query(`INSERT INTO po_cartons(tenant_id,order_id,id,branch_id,supplier_id,code,supplier_ref)
      SELECT p.tenant_id,p.id,(b->>'cartonId')::uuid,p.branch_id,p.supplier_id,b->>'code',b->>'supplierRef'
      FROM purchase_orders p CROSS JOIN jsonb_array_elements($3::jsonb) b WHERE p.tenant_id=$1 AND p.id=$2
      ON CONFLICT DO NOTHING RETURNING id`,[tenantId,order,JSON.stringify(fresh)]);
    if (result.rows.length!==fresh.length) conflict("Carton reference already used. Choose a new reference or leave it blank.");
  }
  await tx.query(`INSERT INTO po_carton_lines(tenant_id,order_id,version,carton_id,position,variant_id,quantity)
    SELECT $1,$2,$3,(box->>'cartonId')::uuid,n,(item->>'variantId')::uuid,(item->>'quantity')::numeric
    FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS boxes(box,n)
    CROSS JOIN jsonb_array_elements(box->'lines') item`,[tenantId,order,version,JSON.stringify(plan)]);
}
