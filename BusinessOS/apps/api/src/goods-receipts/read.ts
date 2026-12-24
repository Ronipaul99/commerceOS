import { ForbiddenException,NotFoundException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import { invalid,PaginationPipe } from "../http/contract.js";
import { mac,unseal } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { WorkspaceService } from "../workspaces/service.js";
import type { Adjustments } from "../inventory/adjustments.js";
import type { Session } from "../inventory/adjustment-model.js";
import type { AdjustmentFixture } from "../inventory/adjustment-policy.js";
import type { InventoryService } from "../inventory/service.js";
import { id } from "../purchase-orders/model.js";
import { note } from "./model.js";
import type { Order,ReceiptPolicy,Result } from "./model.js";

export type Auth=RequestContext["auth"];
type Query=Record<string,unknown>;
type Header=Order & {branchId:string;supplierId:string;status:string;active:boolean};
type Line={variantId:string;sku:string;label:string;barcode:string|null;unit:string;scale:number;
  ordered:string;cancelled:string;received:string;accepted:string;rejected:string;damaged:string;open:string;unitCostMinor:string};
const selectOrder=`SELECT p.id AS "orderId",'PO-'||p.number AS number,v.snapshot->>'supplierName' AS "supplierName",
  v.snapshot->>'branchName' AS "branchName",v.snapshot->>'expectedDate' AS "expectedDate",
  p.version AS "poVersion",v.snapshot->>'currency' AS currency,(v.snapshot->>'exponent')::int AS exponent,
  p.branch_id AS "branchId",p.supplier_id AS "supplierId",v.status,
  (b.status='ACTIVE' AND s.status='ACTIVE' AND EXISTS(SELECT 1 FROM supplier_branches link
    WHERE link.tenant_id=p.tenant_id AND link.supplier_id=p.supplier_id AND link.branch_id=p.branch_id)) AS active,
  (SELECT count(*)::int FROM goods_receipts g WHERE g.tenant_id=p.tenant_id AND g.order_id=p.id) AS "receiptSequence",
  CASE WHEN v.status='CLOSED' THEN 'CLOSED'
    WHEN NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.tenant_id=p.tenant_id AND l.order_id=p.id AND l.version=p.version
      AND l.quantity-l.cancelled>coalesce((SELECT sum(r.received) FROM receipt_lines r WHERE r.tenant_id=l.tenant_id
        AND r.order_id=l.order_id AND r.variant_id=l.variant_id),0)) THEN 'RECEIVED'
    WHEN EXISTS(SELECT 1 FROM goods_receipts g WHERE g.tenant_id=p.tenant_id AND g.order_id=p.id) THEN 'PARTIALLY_RECEIVED'
    ELSE 'OPEN' END AS progress
  FROM purchase_orders p JOIN po_versions v ON v.tenant_id=p.tenant_id AND v.order_id=p.id AND v.version=p.version
  JOIN branches b ON b.tenant_id=p.tenant_id AND b.id=p.branch_id
  JOIN suppliers s ON s.tenant_id=p.tenant_id AND s.id=p.supplier_id
  WHERE p.tenant_id=$1 AND v.status IN ('APPROVED','PARTIALLY_CLOSED','CLOSED')
  AND EXISTS(SELECT 1 FROM po_versions x WHERE x.tenant_id=p.tenant_id AND x.order_id=p.id AND x.action='APPROVE'
    AND x.version>(SELECT max(z.version) FROM po_versions z WHERE z.tenant_id=p.tenant_id AND z.order_id=p.id AND z.status='DRAFT'))`;

// A history page must never expose a delivery if any of its positions is no longer visible.
const visibleReceipt=`NOT EXISTS (SELECT 1 FROM receipt_lines r WHERE r.tenant_id=goods_receipts.tenant_id
  AND r.receipt_id=goods_receipts.id AND NOT (r.branch_id::text||r.location_id::text||r.variant_id::text=ANY($2::text[])))`;

export class ReceiptReader {
  constructor(protected readonly identity:OwnerIdentity,private readonly workspace:WorkspaceService,
    private readonly stock:InventoryService,protected readonly adjustments:Adjustments,
    private readonly positions:AdjustmentFixture,protected readonly policy:ReceiptPolicy) {}

  protected scoped<T>(auth:Auth,write:boolean,work:(ctx:Session)=>Promise<T>) {
    return this.stock.transaction(auth,async tx=>{
      const owner=await this.workspace.lockOnboarding(tx,auth);
      const {tenantId:tenant,membershipId}=owner;
      if (!owner.elevated || owner.tenantStatus!=="ACTIVE" || !this.positions.enabled(tenant) ||
        !this.policy(tenant,membershipId,"read") || write && !this.policy(tenant,membershipId,"write")) throw new ForbiddenException();
      return work({tx,tenant,actor:{...owner,auth,owner:true}});
    });
  }

  protected grants({tenant,actor}:Session) {
    return this.positions.positions(tenant).filter(p=>p.grants[actor.membershipId]?.includes("make"));
  }

  protected async checkReceipt(ctx:Session,receipt:string) {
    const visible=this.grants(ctx).map(p=>p.branchId+p.locationId+p.variantId);
    const found=await ctx.tx.query("SELECT 1 FROM goods_receipts WHERE tenant_id=$1 AND id=$3 AND "+visibleReceipt,
      [ctx.tenant,visible,receipt]);
    if(!found.rows.length) throw new NotFoundException();
  }

  protected async inspect(ctx:Session,orderId:string) {
    const {tx,tenant,actor}=ctx;
    const header=(await tx.query<Header>(selectOrder+" AND p.id=$2 FOR UPDATE OF p",[tenant,orderId])).rows[0];
    if (!header) throw new NotFoundException();
    const {branchId,supplierId,status,active,...summary}=header;
    const lines=(await tx.query<Line>(`SELECT l.variant_id AS "variantId",l.sku,l.label,c.barcode,l.unit,l.scale,
      trim_scale(l.quantity)::text AS ordered,trim_scale(l.cancelled)::text AS cancelled,
      trim_scale(coalesce(r.received,0))::text AS received,trim_scale(coalesce(r.accepted,0))::text AS accepted,
      trim_scale(coalesce(r.rejected,0))::text AS rejected,trim_scale(coalesce(r.damaged,0))::text AS damaged,
      trim_scale(l.quantity-l.cancelled-coalesce(r.received,0))::text AS open,l.unit_cost_minor::text AS "unitCostMinor"
      FROM po_lines l JOIN catalog_variants c ON c.tenant_id=l.tenant_id AND c.id=l.variant_id
      LEFT JOIN (SELECT variant_id,sum(received) received,sum(accepted) accepted,sum(rejected) rejected,sum(damaged) damaged
        FROM receipt_lines WHERE tenant_id=$1 AND order_id=$2 GROUP BY variant_id) r ON r.variant_id=l.variant_id
      WHERE l.tenant_id=$1 AND l.order_id=$2 AND l.version=$3 ORDER BY l.position`,[tenant,orderId,header.poVersion])).rows;
    const grants=this.grants(ctx).filter(p=>p.branchId===branchId);
    if (!grants.length) throw new NotFoundException();
    const canReceive=active && status!=="CLOSED" && summary.progress!=="RECEIVED" && this.policy(tenant,actor.membershipId,"write");
    const locations=canReceive?(await tx.query<{id:string;name:string}>(
      "SELECT id,name FROM stock_locations WHERE tenant_id=$1 AND branch_id=$2 ORDER BY name,id",[tenant,branchId])).rows
      .filter(loc=>lines.some(l=>l.open!=="0" && grants.some(g=>g.variantId===l.variantId && g.locationId===loc.id))):[];
    return {branchId,supplierId,order:{...summary,lines,locations}};
  }

  order(auth:Auth,target:string) {
    return this.scoped(auth,false,async ctx=>(await this.inspect(ctx,id(target))).order);
  }

  page(auth:Auth,query:Query,orders:boolean) {
    return this.scoped(auth,false,async ctx=>{
      const {tenant,tx,actor}=ctx;
      const grants=this.grants(ctx);
      const allowed=orders?[...new Set(grants.map(p=>p.branchId))]:grants.map(p=>p.branchId+p.locationId+p.variantId);
      allowed.sort();
      const {q,orderId,...rest}=query;
      if (orders?orderId!==undefined:q!==undefined) invalid("query");
      const term=orders?(q?note(q,"q",120):""):orderId===undefined?null:id(orderId);
      const {cursor,limit}=new PaginationPipe().transform(rest);
      if(limit>50) invalid("limit");
      const encode=(n:string)=>n+"_"+mac(this.identity.keys.lookup,"grn-page",tenant,actor.membershipId,
        auth.revision,JSON.stringify([orders,term,limit,n,allowed])).toString("hex");
      const after=cursor?.split("_")[0]??null;
      if (cursor && (!after || !/^\d{1,19}$/.test(after) || encode(after)!==cursor)) invalid("cursor");
      const sql=orders?`SELECT "orderId",number,"supplierName","branchName","expectedDate",progress FROM
        (${selectOrder} AND p.branch_id=ANY($5::uuid[]) AND ($2::bigint IS NULL OR p.number<$2)
         AND ($3='' OR strpos(lower(v.snapshot->>'supplierName'),lower($3))>0 OR strpos('PO-'||p.number,upper($3))>0)) o
        WHERE active AND progress IN ('OPEN','PARTIALLY_RECEIVED') ORDER BY substring(number from 4)::bigint DESC LIMIT $4`:
        `SELECT id,result->>'number' AS number,order_id AS "orderId",result->>'orderNumber' AS "orderNumber",
          result->>'supplierName' AS "supplierName",result->>'branchName' AS "branchName",posted_at AS "postedAt",
          result->>'progressAtPost' AS "progressAtPost",(result->>'hasDiscrepancy')::boolean AS "hasDiscrepancy"
          FROM goods_receipts WHERE tenant_id=$1 AND ${visibleReceipt.replace("$2","$5")} AND ($2::bigint IS NULL OR number<$2)
          AND ($3::uuid IS NULL OR order_id=$3) ORDER BY goods_receipts.number DESC LIMIT $4`;
      const rows=(await tx.query<{number:string}>(sql,[tenant,after,term,limit+1,allowed])).rows;
      const items=rows.slice(0,limit);
      return {items,nextCursor:rows.length>limit?encode(items.at(-1)!.number.split("-")[1]!):null};
    });
  }

  detail(auth:Auth,target:string) {
    return this.scoped(auth,false,async ctx=>{
      const {tenant,tx}=ctx;
      const receipt=id(target);
      await this.checkReceipt(ctx,receipt);
      const row=(await tx.query<{result:Result;branch_id:string;location_name:string;member_id:string;currency:string;exponent:number;evidence:Buffer}>(
        "SELECT g.result,g.branch_id,l.name AS location_name,g.member_id,g.currency,g.exponent,g.evidence FROM goods_receipts g JOIN stock_locations l ON l.tenant_id=g.tenant_id AND l.id=g.location_id WHERE g.tenant_id=$1 AND g.id=$2",[tenant,receipt])).rows[0];
      if (!row) throw new NotFoundException();
      const data=unseal<{invoiceReference:string;deliveryReference:string}>(this.identity.keys.sealing,"grn:"+tenant+":"+receipt,row.evidence);
      const lines=await tx.query<{id:string;sku:string;label:string;unit:string;unitCostMinor:string;evidence:Buffer;dispositions:unknown[]}>(
        `SELECT r.id,r.sku,p.label,r.unit,r.unit_cost_minor::text AS "unitCostMinor",r.evidence,
          coalesce((SELECT jsonb_agg(jsonb_build_object('sourceId',d.id,'condition',d.condition,'quantity',trim_scale(d.quantity)::text,
            'adjustmentId',a.id,'state',a.status,'quarantineId',q.id) ORDER BY d.condition)
          FROM receipt_dispositions d JOIN LATERAL (SELECT id,status FROM adjustments WHERE tenant_id=d.tenant_id
            AND source_type='INSPECTED_LINE' AND source_ref=d.id::text ORDER BY submitted_at DESC,id DESC LIMIT 1) a ON true
          LEFT JOIN quarantine_lots q ON q.tenant_id=d.tenant_id AND q.intake_adjustment_id=a.id
          WHERE d.tenant_id=r.tenant_id AND d.line_id=r.id),'[]') AS dispositions
          FROM receipt_lines r JOIN po_lines p ON p.tenant_id=r.tenant_id AND p.order_id=r.order_id
            AND p.version=r.po_version AND p.variant_id=r.variant_id
          WHERE r.tenant_id=$1 AND r.receipt_id=$2 ORDER BY r.position`,[tenant,receipt]);
      return {...row.result,...data,branchId:row.branch_id,locationName:row.location_name,actorMembershipId:row.member_id,currency:row.currency,exponent:row.exponent,
        lines:lines.rows.map(({evidence,...line},i)=>({...row.result.lines[i],...line,
          ...unseal<{lotReference:string;inspectionNote:string}>(this.identity.keys.sealing,"grn-line:"+tenant+":"+line.id,evidence)}))};
    });
  }
}
