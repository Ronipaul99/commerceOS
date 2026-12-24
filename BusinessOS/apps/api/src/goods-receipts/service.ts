import { isMarketCurrency } from "../market-currency.js";
import {randomUUID} from "node:crypto";
import {NotFoundException} from "@nestjs/common";
import {mac,seal,uuid} from "../owner-auth/crypto.js";
import {conflict,reject} from "../catalog-products/model.js";
import {invalid,requireMatchingFingerprint} from "../http/contract.js";
import {decimal,scaled} from "../inventory/model.js";
import {LabelReader} from "./labels.js";
import {inspection} from "./cartons.js";
import type {Auth} from "./read.js";
import {normalized,parseReceipt,tag} from "./model.js";
import type {Result} from "./model.js";

export class GoodsReceipts extends LabelReader {
  post(auth:Auth,input:unknown,match:unknown,key:string,request:string,target?:string) {
    return this.scoped(auth,true,async ctx=>{
      const {tx,tenant,actor}=ctx;
      if(typeof match!=="string" || !/^"[1-9]\d{0,9}-\d{1,10}"$/.test(match)) invalid("If-Match");
      const box=target===undefined?undefined:inspection(target,input);
      const claim=box?.claim;
      const body=parseReceipt(box?box.receipt:input);
      const {orderId,locationId,deliveryReference,invoiceReference}=body;
      const digest=(purpose:string,...parts:string[])=>mac(this.identity.keys.lookup,"grn-"+purpose,tenant,...parts).toString("hex");
      const command=digest("key",key);
      const fingerprint=digest("body",actor.membershipId,actor.userId,match,JSON.stringify(claim?{body,claim}:body));
      const replay=(await tx.query<{result:Result;fingerprint:string}>(
        "SELECT result,fingerprint FROM goods_receipts WHERE tenant_id=$1 AND key_digest=$2",[tenant,command])).rows[0];
      if(replay){
        await this.checkReceipt(ctx,replay.result.id);
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        return claim?{result:replay.result,alreadyPosted:true}:replay.result;
      }
      const {order,branchId,supplierId}=await this.inspect(ctx,orderId);
      if(claim){
        const identity=await this.identify(ctx,claim.checkedCode,orderId);
        if(identity.cartonId!==claim.cartonId||identity.source!==claim.source)throw new NotFoundException();
        const prior=await this.prior(ctx,identity);
        if(prior)return {result:prior,alreadyPosted:true};
        const plan=await this.preview(ctx,{order,branchId},identity);
        if(!plan.locationIds.includes(locationId)||body.lines.some(l=>!plan.lines.some(p=>p.variantId===l.variantId)))
          throw new NotFoundException();
        if(!claim.discrepancy && plan.lines.some(p=>!body.lines.some(l=>l.variantId===p.variantId && l.received===p.quantity)))
          reject("discrepancy","Explain the difference from the expected carton contents.");
      }
      if(!isMarketCurrency(order.currency,order.exponent))
        conflict("PO_STATE_CHANGED","New receipts require an INR purchase order.");
      const delivery=digest("delivery",supplierId,normalized(deliveryReference));
      if((await tx.query("SELECT 1 FROM goods_receipts WHERE tenant_id=$1 AND supplier_id=$2 AND delivery_key=$3",
        [tenant,supplierId,delivery])).rows.length) conflict("DUPLICATE_DELIVERY","This supplier delivery is already recorded. Check receipt history.");
      if(match!==tag(order)) conflict("VERSION_CONFLICT","The order or its receipts have changed. Reload and inspect again.");
      if(!order.locations.some(l=>l.id===locationId)) throw new NotFoundException();
      const receipt=randomUUID(),event=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
      const number=(await tx.query<{next:string}>("SELECT (coalesce(max(number),0)+1)::text AS next FROM goods_receipts WHERE tenant_id=$1",[tenant])).rows[0]!.next;
      const at=new Date();
      const postings=[];
      for(const inputLine of body.lines){
        const {variantId,received,accepted,rejected,damaged,precision}=inputLine;
        const item=order.lines.find(l=>l.variantId===variantId);
        if(!item) throw new NotFoundException();
        if(precision>item.scale) reject("quantity","Check the stock unit precision.");
        if(scaled(received)>scaled(item.open)) conflict("EXCESS_RECEIPT","Received quantity exceeds the outstanding amount.");
        const lineId=randomUUID();
        const defects=[];
        if(damaged!=="0") defects.push({id:randomUUID(),quantity:damaged,reason:"DAMAGED" as const});
        if(rejected!=="0") defects.push({id:randomUUID(),quantity:rejected,reason:"DEFECTIVE" as const});
        const {movementId,links}=await this.adjustments.receive(ctx,{branchId,locationId,variantId},
          item.unit,item.scale,accepted,lineId,defects,correlation);
        item.open=decimal(scaled(item.open)-scaled(received));
        const line={id:lineId,variantId,received,accepted,rejected,damaged,openAfter:item.open,movementId,
          inspectionSourceIds:links.map(d=>d.id)};
        postings.push({line,links,item,inputLine});
      }
      const result:Result={id:receipt,number:"GRN-"+number,orderId,orderNumber:order.number,branchName:order.branchName,
        supplierName:order.supplierName,postedAt:at.toISOString(),poVersion:order.poVersion,receiptSequence:order.receiptSequence+1,
        progressAtPost:order.lines.some(l=>l.open!=="0")?"PARTIALLY_RECEIVED":"RECEIVED",locationId,
        hasDiscrepancy:!!claim?.discrepancy||postings.some(p=>p.links.length>0),lines:postings.map(p=>p.line)};
      await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
        aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES($1,$2,$3,'purchasing.goods_received',1,'GOODS_RECEIPT',$4,1,$5,$6,$7,'receipt-verification')`,
      [event,tenant,branchId,receipt,correlation,orderId,{receiptId:receipt,orderId,sequence:result.receiptSequence}]);
      await tx.query(`INSERT INTO goods_receipts(tenant_id,id,order_id,branch_id,supplier_id,location_id,member_id,user_id,
        event_id,correlation_id,number,po_version,receipt_sequence,currency,exponent,delivery_key,key_digest,fingerprint,evidence,posted_at,result)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [tenant,receipt,orderId,branchId,supplierId,locationId,actor.membershipId,actor.userId,event,correlation,number,
        order.poVersion,result.receiptSequence,order.currency,order.exponent,delivery,command,fingerprint,
        seal(this.identity.keys.sealing,"grn:"+tenant+":"+receipt,{deliveryReference,invoiceReference}),at,result]);
      for(const [index,{line,item,links,inputLine}] of postings.entries()){
        const {lotReference,inspectionNote}=inputLine;
        await tx.query(`INSERT INTO receipt_lines(tenant_id,id,receipt_id,order_id,branch_id,location_id,variant_id,
          po_version,position,sku,unit,scale,received,accepted,rejected,damaged,unit_cost_minor,movement_id,evidence)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [tenant,line.id,receipt,orderId,branchId,locationId,line.variantId,order.poVersion,index+1,item.sku,item.unit,item.scale,
          line.received,line.accepted,line.rejected,line.damaged,item.unitCostMinor,line.movementId,
          seal(this.identity.keys.sealing,"grn-line:"+tenant+":"+line.id,{lotReference,inspectionNote})]);
        for(const link of links) await tx.query(`INSERT INTO receipt_dispositions(tenant_id,id,line_id,branch_id,location_id,
          variant_id,adjustment_id,condition,quantity) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [tenant,link.id,line.id,branchId,locationId,line.variantId,link.adjustmentId,link.reason,link.quantity]);
      }
      if(claim){
        await tx.query(`INSERT INTO receipt_cartons(tenant_id,order_id,carton_id,receipt_id,po_version,branch_id,location_id,source,evidence)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[tenant,orderId,claim.cartonId,receipt,order.poVersion,branchId,
          locationId,claim.source,seal(this.identity.keys.sealing,"grn-box:"+tenant+":"+receipt,claim)]);
        return {result,alreadyPosted:false};
      }
      return result;
    });
  }
}
