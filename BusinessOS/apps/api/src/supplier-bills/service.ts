import { isMarketCurrency } from "../market-currency.js";
import { randomUUID } from "node:crypto";
import { NotFoundException } from "@nestjs/common";
import { invalid,PaginationPipe,requireMatchingFingerprint } from "../http/contract.js";
import { mac,seal,unseal,uuid } from "../owner-auth/crypto.js";
import { conflict } from "../catalog-products/model.js";
import { id } from "../purchase-orders/model.js";
import { ReceiptReader } from "../goods-receipts/read.js";
import { normalized,tag } from "../goods-receipts/model.js";
import type { Session,Auth } from "../inventory/adjustment-model.js";
import { compare,parseBill } from "./model.js";
import type { Source,Comparison,Receipt } from "./model.js";

type Query=Record<string,unknown>;
type Header={id:string;number:string;comparison:string};
type Stored=Header & {actorMembershipId:string;createdAt:Date;invoiceDate:string;dueDate:string;snapshot:Comparison;evidence:Buffer};
type Delivery={id:string;number:string;evidence:Buffer;lines:Receipt["lines"]};
const visible=`NOT EXISTS(SELECT 1 FROM receipt_lines l WHERE l.tenant_id=g.tenant_id AND l.receipt_id=g.id
  AND NOT (l.branch_id::text||l.location_id::text||l.variant_id::text=ANY($2::text[])))`;
const visibleBill=`NOT EXISTS(SELECT 1 FROM supplier_bill_receipts x JOIN goods_receipts g
  ON g.tenant_id=x.tenant_id AND g.id=x.receipt_id WHERE x.tenant_id=b.tenant_id AND x.bill_id=b.id
  AND NOT (${visible}))`;
const available=`NOT EXISTS(SELECT 1 FROM supplier_bill_receipts x WHERE x.tenant_id=g.tenant_id AND x.receipt_id=g.id)`;
const summary=`b.id,'BILL-'||b.number AS number,b.comparison,b.due_date::text AS "dueDate",
  b.snapshot->>'orderNumber' AS "orderNumber",b.snapshot->>'supplierName' AS "supplierName",
  b.snapshot->>'branchName' AS "branchName",b.total_minor::text AS "totalMinor",b.currency,b.exponent`;

export class SupplierBills extends ReceiptReader {
  private access(ctx:Session){
    return this.grants(ctx).map(p=>p.branchId+p.locationId+p.variantId).sort();
  }

  list(auth:Auth,query:Query,receipts:boolean){
    return this.scoped(auth,false,async ctx=>{
      const {tenant,tx,actor}=ctx;
      const {receiptId,...filters}=query;
      if(receipts && receiptId!==undefined)invalid("query");
      const linked=receiptId===undefined?null:id(receiptId);
      const {limit,cursor}=new PaginationPipe().transform(filters);
      if(limit>50)invalid("limit");
      const allowed=this.access(ctx);
      const encode=(n:string)=>n+"_"+mac(this.identity.keys.lookup,"bill-page",tenant,actor.membershipId,
        auth.revision,JSON.stringify([receipts,linked,limit,n,allowed])).toString("hex");
      const after=cursor?.split("_")[0]??null;
      if(cursor && (!after || !/^\d{1,19}$/.test(after) || encode(after)!==cursor))invalid("cursor");
      const sql=receipts?`SELECT g.id,'GRN-'||g.number AS number,g.result->>'orderNumber' AS "orderNumber",
        g.result->>'supplierName' AS "supplierName",g.result->>'branchName' AS "branchName",g.posted_at AS "postedAt"
        FROM goods_receipts g WHERE g.tenant_id=$1 AND ${visible} AND ${available}
        AND ($3::bigint IS NULL OR g.number<$3) ORDER BY g.number DESC LIMIT $4`:
        `SELECT ${summary},b.evidence FROM supplier_bills b WHERE b.tenant_id=$1 AND ${visibleBill}
        AND ($5::uuid IS NULL OR EXISTS(SELECT 1 FROM supplier_bill_receipts x WHERE x.tenant_id=b.tenant_id
          AND x.bill_id=b.id AND x.receipt_id=$5))
        AND ($3::bigint IS NULL OR b.number<$3) ORDER BY b.number DESC LIMIT $4`;
      const rows=(await tx.query<{id:string;number:string;evidence?:Buffer}>(sql,
        [tenant,allowed,after,limit+1,...(receipts?[]:[linked])])).rows;
      const items=rows.slice(0,limit).map(({evidence,...row})=>evidence?{...row,
        reference:unseal<{reference:string}>(this.identity.keys.sealing,"bill:"+tenant+":"+row.id,evidence).reference}:row);
      return {items,nextCursor:rows.length>limit?encode(items.at(-1)!.number.split("-")[1]!):null};
    });
  }

  private async stored(ctx:Session,bill:string){
    const row=(await ctx.tx.query<Stored>(`SELECT ${summary},b.created_at AS "createdAt",b.invoice_date::text AS "invoiceDate",
      b.member_id AS "actorMembershipId",b.snapshot,b.evidence FROM supplier_bills b
      WHERE b.tenant_id=$1 AND ${visibleBill} AND b.id=$3`,[ctx.tenant,this.access(ctx),bill])).rows[0];
    if(!row)throw new NotFoundException();
    const {snapshot,evidence,...header}=row;
    return {...header,...snapshot,...unseal<{reference:string;note:string}>(this.identity.keys.sealing,
      "bill:"+ctx.tenant+":"+bill,evidence)};
  }

  detailBill(auth:Auth,target:string){
    return this.scoped(auth,false,ctx=>this.stored(ctx,id(target)));
  }

  source(auth:Auth,target:string){
    return this.scoped(auth,true,async ctx=>{
      const anchor=id(target);
      const {source,order}=await this.prepare(ctx,anchor);
      return {source,etag:tag(order)};
    });
  }

  private async prepare(ctx:Session,anchor:string,selected?:string[]) {
    const {tenant,tx}=ctx;
    const allowed=this.access(ctx);
    const first=(await tx.query<{order_id:string}>(`SELECT g.order_id FROM goods_receipts g
      WHERE g.tenant_id=$1 AND ${visible} AND g.id=$3`,[tenant,allowed,anchor])).rows[0];
    if(!first)throw new NotFoundException();
    const {order,branchId,supplierId}=await this.inspect(ctx,first.order_id);
    if(!isMarketCurrency(order.currency,order.exponent))
      conflict("BILL_CONFLICT","New supplier bills require an INR purchase order.");
    const rows=(await tx.query<Delivery>(`SELECT g.id,'GRN-'||g.number AS number,g.evidence,
      (SELECT jsonb_agg(jsonb_build_object('variantId',l.variant_id,'received',trim_scale(l.received)::text,
        'accepted',trim_scale(l.accepted)::text,'rejected',trim_scale(l.rejected)::text,'damaged',trim_scale(l.damaged)::text)
        ORDER BY l.position) FROM receipt_lines l WHERE l.tenant_id=g.tenant_id AND l.receipt_id=g.id) AS lines
      FROM goods_receipts g WHERE g.tenant_id=$1 AND ${visible} AND ${available} AND g.order_id=$3
      AND ($4::uuid[] IS NULL OR g.id=ANY($4)) ORDER BY (g.id=$5) DESC,g.number DESC LIMIT 50`,
    [tenant,allowed,order.orderId,selected??null,anchor])).rows;
    if(!rows.some(r=>r.id===anchor))conflict("BILL_CONFLICT","This receipt already has a draft. Check supplier bills.");
    if(selected && rows.length!==selected.length)throw new NotFoundException();
    const quotes=(await tx.query<{id:string;tax:string;shipping:string}>(`SELECT l.variant_id AS id,l.tax_minor::text tax,
      v.snapshot->>'shippingMinor' shipping FROM po_lines l JOIN po_versions v USING(tenant_id,order_id,version)
      WHERE l.tenant_id=$1 AND l.order_id=$2 AND l.version=$3`,[tenant,order.orderId,order.poVersion])).rows;
    const {orderId,number:orderNumber,branchName,supplierName,currency,exponent,poVersion,receiptSequence}=order;
    const source:Source={orderId,orderNumber,branchName,supplierName,currency,exponent,poVersion,receiptSequence,
      shippingMinor:quotes[0]!.shipping,
      lines:order.lines.map(({variantId,sku,label,unit,scale,ordered,cancelled,open,unitCostMinor})=>({
        variantId,sku,label,unit,scale,ordered,cancelled,open,unitCostMinor,taxMinor:quotes.find(q=>q.id===variantId)!.tax})),
      receipts:rows.map(({evidence,...row})=>({...row,invoiceReference:unseal<{invoiceReference:string}>(
        this.identity.keys.sealing,"grn:"+tenant+":"+row.id,evidence).invoiceReference}))};
    return {source,order,branchId,supplierId};
  }

  capture(auth:Auth,value:unknown,match:unknown,command?:{key:string;request:string}){
    return this.scoped(auth,true,async ctx=>{
      const {tx,tenant,actor}=ctx;
      if(typeof match!=="string" || !/^"[1-9]\d{0,9}-\d{1,10}"$/.test(match))invalid("If-Match");
      const body=parseBill(value);
      const digest=(purpose:string,...parts:string[])=>mac(this.identity.keys.lookup,"supplier-bill-"+purpose,tenant,...parts).toString("hex");
      const fingerprint=digest("command",actor.membershipId,actor.userId,match,JSON.stringify(body));
      const key=command?digest("key",command.key):null;
      if(key){
        const prior=(await tx.query<{id:string;fingerprint:string}>(
          "SELECT id,fingerprint FROM supplier_bills WHERE tenant_id=$1 AND key_digest=$2",[tenant,key])).rows[0];
        if(prior){
          const {id,number,comparison}=await this.stored(ctx,prior.id);
          requireMatchingFingerprint(prior.fingerprint,fingerprint);
          return {id,number,comparison};
        }
      }
      const {source,order,branchId,supplierId}=await this.prepare(ctx,body.receiptIds[0]!,body.receiptIds);
      if(tag(order)!==match)conflict("BILL_CONFLICT","Order or deliveries changed. Reload before reviewing.");
      const invoice=digest("reference",supplierId,normalized(body.reference));
      if((await tx.query("SELECT 1 FROM supplier_bills WHERE tenant_id=$1 AND supplier_id=$2 AND invoice_key=$3",
        [tenant,supplierId,invoice])).rows.length)conflict("BILL_CONFLICT","Invoice already recorded for this supplier. Check existing drafts.");
      const snapshot=compare(source,body);
      if(!command)return snapshot;
      const bill=randomUUID(),event=randomUUID(),correlation=uuid.test(command.request)?command.request:randomUUID();
      const number=(await tx.query<{n:string}>("SELECT (coalesce(max(number),0)+1)::text n FROM supplier_bills WHERE tenant_id=$1",
        [tenant])).rows[0]!.n;
      await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
        aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES($1,$2,$3,'purchasing.supplier_bill_recorded',1,'SUPPLIER_BILL',$4,1,$5,$6,$7,'bill-verification')`,
      [event,tenant,branchId,bill,correlation,source.orderId,{billId:bill,orderId:source.orderId}]);
      const evidence=seal(this.identity.keys.sealing,"bill:"+tenant+":"+bill,{reference:body.reference,note:body.note});
      await tx.query(`INSERT INTO supplier_bills(tenant_id,id,number,order_id,po_version,supplier_id,branch_id,member_id,user_id,
        event_id,correlation_id,invoice_key,key_digest,fingerprint,evidence,invoice_date,due_date,currency,exponent,total_minor,comparison,snapshot)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
      [tenant,bill,number,source.orderId,source.poVersion,supplierId,branchId,actor.membershipId,actor.userId,event,correlation,
        invoice,key,fingerprint,evidence,body.invoiceDate,body.dueDate,source.currency,source.exponent,body.totalMinor,snapshot.comparison,snapshot]);
      await tx.query(`INSERT INTO supplier_bill_receipts(tenant_id,bill_id,order_id,receipt_id)
        SELECT $1,$2,$3,unnest($4::uuid[])`,[tenant,bill,source.orderId,body.receiptIds]);
      return {id:bill,number:"BILL-"+number,comparison:snapshot.comparison};
    });
  }
}
