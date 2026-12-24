import { NotFoundException } from "@nestjs/common";
import { conflict,reject } from "../catalog-products/model.js";
import { invalid,requireMatchingFingerprint } from "../http/contract.js";
import { mac } from "../owner-auth/crypto.js";
import { amount,decimal,scaled } from "../inventory/model.js";
import type { Session } from "../inventory/adjustment-model.js";
import { availability,boxes,newCarton } from "../purchase-orders/cartons.js";
import { extended,id,record } from "../purchase-orders/model.js";
import { isMarketCurrency } from "../market-currency.js";
import { closed,note,tag } from "./model.js";
import type { Result } from "./model.js";
import { ReceiptReader } from "./read.js";
import type { Auth } from "./read.js";

type Source="PLANNED"|"DOCK"|"SUPPLIER";
type Destination={branchId:string;order:{orderId:string;poVersion:number;receiptSequence:number;currency:string;exponent:number;
  locations:{id:string}[];lines:{variantId:string;open:string;scale:number;unitCostMinor:string}[]}};
type Item={variantId:string;quantity:string};
type Identity={cartonId:string;orderId:string;code:string;supplierRef:string|null;dockVersion:number|null;locationId:string|null};
function checked(value:unknown){
  if(typeof value!=="string" || !/^[!-~]{1,48}$/.test(value) || value.includes("://")) invalid("code");
  return value.toUpperCase();
}
export function inspection(target:string,value:unknown){
  const body=closed(value,["receipt","checkedCode","source","discrepancy"]);
  const {source}=body;
  if(source!=="PLANNED" && source!=="SUPPLIER" && source!=="DOCK") invalid("source");
  return {receipt:body.receipt,claim:{cartonId:id(target),source:source as Source,
    checkedCode:checked(body.checkedCode),discrepancy:note(body.discrepancy,"discrepancy",240)}};
}

export class CartonReader extends ReceiptReader {
  protected async identify(ctx:Session,code:string,orderId?:string){
    const rows=(await ctx.tx.query<Identity>(`SELECT c.id AS "cartonId",c.order_id AS "orderId",c.code,
      c.supplier_ref AS "supplierRef",d.version AS "dockVersion",d.location_id AS "locationId"
      FROM po_cartons c LEFT JOIN receipt_docks d ON d.tenant_id=c.tenant_id AND d.order_id=c.order_id AND d.carton_id=c.id
      WHERE c.tenant_id=$1 AND (c.code=$2 OR c.supplier_ref=$2) AND ($3::uuid IS NULL OR c.order_id=$3)
      AND c.branch_id=ANY($4::uuid[]) LIMIT 2`,[ctx.tenant,code,orderId??null,this.grants(ctx).map(g=>g.branchId)])).rows;
    if(!rows[0]) throw new NotFoundException();
    if(rows.length!==1)conflict("CARTON_AMBIGUOUS","Find the specific PO and check the carton again.");
    const box=rows[0];
    const source:Source=box.code!==code?"SUPPLIER":box.dockVersion?"DOCK":"PLANNED";
    return {...box,source};
  }

  protected async prior(ctx:Session,box:Identity){
    const prior=(await ctx.tx.query<{result:Result}>(`SELECT g.result FROM receipt_cartons c JOIN goods_receipts g
      ON g.tenant_id=c.tenant_id AND g.id=c.receipt_id WHERE c.tenant_id=$1 AND c.order_id=$2 AND c.carton_id=$3`,
    [ctx.tenant,box.orderId,box.cartonId])).rows[0];
    if(prior)await this.checkReceipt(ctx,prior.result.id);
    return prior?.result;
  }

  private async available(ctx:Session,{order}:Destination){
    const scope={tx:ctx.tx,tenantId:ctx.tenant};
    const plan=await boxes(scope,{id:order.orderId,version:order.poVersion});
    const state=await availability(scope,order.orderId,plan,new Map(order.lines.map(l=>[l.variantId,scaled(l.open)])));
    return {plan,...state};
  }

  private async destinations(ctx:Session,{branchId,order}:Destination,items:Item[],location?:string|null){
    const grants=this.grants(ctx).filter(g=>g.branchId===branchId);
    const allowed=order.locations.filter(l=>(!location||location===l.id)&&items.every(item=>
      grants.some(g=>g.locationId===l.id&&g.variantId===item.variantId)));
    if(!allowed.length||!isMarketCurrency(order.currency,order.exponent))throw new NotFoundException();
    const active=await ctx.tx.query(`SELECT v.id FROM catalog_variants v JOIN catalog_products p
      ON v.tenant_id=p.tenant_id AND v.product_id=p.id WHERE v.tenant_id=$1 AND v.id=ANY($2::uuid[])
      AND v.status='ACTIVE' AND p.status='ACTIVE' ORDER BY v.id FOR SHARE OF v,p`,[ctx.tenant,items.map(l=>l.variantId)]);
    if(active.rows.length!==items.length)throw new NotFoundException();
    return allowed.map(l=>l.id);
  }

  protected async preview(ctx:Session,dest:Destination,box:Identity & {source:Source}){
    const {order}=dest;
    const {orderId,poVersion,receiptSequence}=order;
    const {plan,blocked,free}=await this.available(ctx,dest);
    const assigned=plan.find(b=>b.cartonId===box.cartonId);
    const items=box.dockVersion===poVersion?(await ctx.tx.query<Item>(`SELECT variant_id AS "variantId",
      trim_scale(quantity)::text AS quantity FROM receipt_dock_lines WHERE tenant_id=$1 AND order_id=$2
      AND carton_id=$3 AND version=$4 ORDER BY variant_id`,[ctx.tenant,orderId,box.cartonId,poVersion])).rows:assigned?.lines;
    if(!items?.length)throw new NotFoundException();
    const locationIds=await this.destinations(ctx,dest,items,box.locationId);
    if(assigned?blocked(assigned):items.some(l=>(free.get(l.variantId)??0n)<scaled(l.quantity)))
      conflict("RECONCILE_CARTON","Check the plan against previous deliveries before receiving this carton.");
    const lines=items.map(l=>({...l,extensionMinor:extended(scaled(l.quantity),
      BigInt(order.lines.find(item=>item.variantId===l.variantId)!.unitCostMinor)).toString()}));
    return {orderId,poVersion,receiptSequence,cartonId:box.cartonId,source:box.source,
      code:box.source==="SUPPLIER"?box.supplierRef!:box.code,lines,locationIds,
      totalMinor:lines.reduce((sum,l)=>sum+BigInt(l.extensionMinor),0n).toString()};
  }

  lookup(auth:Auth,query:Record<string,unknown>){
    return this.scoped(auth,false,async ctx=>{
      closed(query,["code","orderId"]);
      const box=await this.identify(ctx,checked(query.code),query.orderId===undefined?undefined:id(query.orderId));
      const dest=await this.inspect(ctx,box.orderId);
      const prior=await this.prior(ctx,box);
      return prior?{state:"POSTED",receiptId:prior.id}:{state:"OPEN",preview:await this.preview(ctx,dest,box)};
    });
  }

  assign(auth:Auth,target:string,value:unknown,match:unknown,key:string){
    return this.scoped(auth,true,async ctx=>{
      const {tenant,tx,actor}=ctx;
      const orderId=id(target),body=record(value,["locationId","lines"]),locationId=id(body.locationId);
      if(typeof match!=="string"||!Array.isArray(body.lines)||!body.lines.length||body.lines.length>50)invalid("assignment");
      const dest=await this.inspect(ctx,orderId);
      const {order,branchId,supplierId}=dest;
      const lines=body.lines.map(raw=>{
        const item=record(raw,["variantId","quantity"]);
        const variantId=id(item.variantId),line=order.lines.find(l=>l.variantId===variantId);
        if(!line)throw new NotFoundException();
        return {variantId,quantity:decimal(amount(item.quantity,line.scale))};
      });
      if(new Set(lines.map(l=>l.variantId)).size!==lines.length)reject("lines","Enter each variant once.");
      await this.destinations(ctx,dest,lines,locationId);
      const digest=(...args:string[])=>mac(this.identity.keys.lookup,"grn-dock",tenant,actor.membershipId,...args).toString("hex");
      const command=digest(key),fingerprint=digest(orderId,match,locationId,JSON.stringify(lines));
      const replay=(await tx.query<{code:string;fingerprint:string}>(`SELECT c.code,d.fingerprint FROM receipt_docks d JOIN po_cartons c
        ON c.tenant_id=d.tenant_id AND c.order_id=d.order_id AND c.id=d.carton_id
        WHERE d.tenant_id=$1 AND d.member_id=$2 AND d.command_key=$3`,[tenant,actor.membershipId,command])).rows[0];
      if(replay){
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        const box=await this.identify(ctx,replay.code,orderId);
        if(await this.prior(ctx,box))conflict("ALREADY_POSTED","Check the original receipt.");
        return this.preview(ctx,dest,box);
      }
      if(match!==tag(order))conflict("VERSION_CONFLICT","Refresh the order before assigning a box.");
      const {cartonId,code}=newCarton();
      await tx.query(`INSERT INTO po_cartons(tenant_id,order_id,id,branch_id,supplier_id,code)
        VALUES($1,$2,$3,$4,$5,$6)`,[tenant,orderId,cartonId,branchId,supplierId,code]);
      await tx.query(`INSERT INTO receipt_docks(tenant_id,order_id,carton_id,version,branch_id,location_id,member_id,user_id,command_key,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[tenant,orderId,cartonId,order.poVersion,branchId,locationId,actor.membershipId,actor.userId,command,fingerprint]);
      await tx.query(`INSERT INTO receipt_dock_lines(tenant_id,order_id,carton_id,version,variant_id,quantity)
        SELECT $1,$2,$3,$4,(l->>'variantId')::uuid,(l->>'quantity')::numeric FROM jsonb_array_elements($5::jsonb) l`,
      [tenant,orderId,cartonId,order.poVersion,JSON.stringify(lines)]);
      return this.preview(ctx,dest,await this.identify(ctx,code,orderId));
    });
  }
}
