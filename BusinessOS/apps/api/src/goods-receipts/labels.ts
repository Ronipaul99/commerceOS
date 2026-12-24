import {randomUUID} from "node:crypto";
import {NotFoundException} from "@nestjs/common";
import {mac,seal,unseal} from "../owner-auth/crypto.js";
import {conflict,reject} from "../catalog-products/model.js";
import {invalid,requireMatchingFingerprint} from "../http/contract.js";
import type {Session} from "../inventory/adjustment-model.js";
import {id} from "../purchase-orders/model.js";
import {closed,note} from "./model.js";
import type {Auth} from "./read.js";
import {CartonReader} from "./cartons.js";

type Balance={lineId:string;variantId:string;accepted:string;confirmed:string;code:string|null;version:number;
  action:string|null;copies:number|null;batch:string|null;printed:string|null;requested:number|null};

export class LabelReader extends CartonReader {
  private async balances({tenant,tx}:Session,receipt:string,target?:string){
    const rows=(await tx.query<Balance>(`SELECT l.id AS "lineId",l.variant_id AS "variantId",trim_scale(l.accepted)::text AS accepted,
      (SELECT c.value FROM catalog_variant_codes c WHERE c.tenant_id=l.tenant_id AND c.variant_id=l.variant_id
        AND c.kind='PRIMARY' AND c.retired_at IS NULL AND c.normalized_value=upper(btrim(v.barcode) COLLATE "C")
        AND c.value ~ '^[!-~]{1,48}$' AND v.status='ACTIVE' AND p.status='ACTIVE') AS code,
      coalesce(a.version,0)+1 AS version,a.id AS batch,a.code AS printed,a.action,a.copies,b.copies AS requested,
      (SELECT coalesce(sum(h.copies),0)::text FROM receipt_label_actions h
        LEFT JOIN receipt_label_actions issue ON issue.tenant_id=h.tenant_id AND issue.line_id=h.line_id AND issue.id=h.batch_id
        WHERE h.tenant_id=l.tenant_id AND h.line_id=l.id AND (h.action='EXISTING' OR issue.action='PRINT')) AS confirmed
      FROM receipt_lines l JOIN catalog_variants v ON v.tenant_id=l.tenant_id AND v.id=l.variant_id
      JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
      LEFT JOIN LATERAL (SELECT * FROM receipt_label_actions h WHERE h.tenant_id=l.tenant_id AND h.line_id=l.id
        ORDER BY version DESC LIMIT 1) a ON true
      LEFT JOIN receipt_label_actions b ON b.tenant_id=a.tenant_id AND b.line_id=a.line_id AND b.id=a.batch_id
      WHERE l.tenant_id=$1 AND l.receipt_id=$2 AND l.unit='EA' AND l.scale=0 AND l.accepted>0
      AND ($3::uuid IS NULL OR l.id=$3) ORDER BY l.position`,[tenant,receipt,target??null])).rows;
    return rows.map(({lineId,variantId,accepted,confirmed,code,version,action,batch,copies,requested,printed})=>{
      const replacement=action==="REPRINT",pending=replacement||action==="PRINT"?copies!:0;
      const outcome=pending?"Pending confirmation":action==="CONFIRM"?
        (!copies?"Print failed":copies===requested?"Applied":"Partly applied"):
        action==="FLAG"?"Flagged for catalog review":action==="EXISTING"?"Existing labels checked":"Not started";
      return {lineId,variantId,accepted,confirmed,version,...(code&&(!pending||printed===code)?{code}:{}),
        pending,replacement,...(pending?{batchId:batch!}:{}),outcome,
        remaining:String(BigInt(accepted)-BigInt(confirmed)-BigInt(replacement?0:pending))};
    });
  }

  labels(auth:Auth,target:string){
    return this.scoped(auth,false,async ctx=>{
      const receipt=id(target);
      await this.checkReceipt(ctx,receipt);
      const box=(await ctx.tx.query<{code:string;evidence:Buffer}>(`SELECT c.code,r.evidence FROM receipt_cartons r JOIN po_cartons c
        ON c.tenant_id=r.tenant_id AND c.order_id=r.order_id AND c.id=r.carton_id WHERE r.tenant_id=$1 AND r.receipt_id=$2`,
      [ctx.tenant,receipt])).rows[0];
      const discrepancy=box && unseal<{discrepancy:string}>(this.identity.keys.sealing,"grn-box:"+ctx.tenant+":"+receipt,box.evidence).discrepancy;
      return {lines:await this.balances(ctx,receipt),canWrite:this.policy(ctx.tenant,ctx.actor.membershipId,"write"),
        ...(box?{cartonCode:box.code}:{}),...(discrepancy?{discrepancy}:{})};
    });
  }

  labelAction(auth:Auth,target:string,value:unknown,match:unknown,key:string,batchId?:string){
    return this.scoped(auth,true,async ctx=>{
      const {tenant,actor,tx}=ctx;
      const receipt=id(target),batch=batchId===undefined?null:id(batchId);
      const body=closed(value,["lineId","sample","reason",...(batch?["applied"]:["action","copies"])]);
      const lineId=id(body.lineId),count=batch?body.applied:body.copies,action=batch?"CONFIRM":body.action;
      if(!batch&&action!=="PRINT"&&action!=="REPRINT"&&action!=="EXISTING"&&action!=="FLAG")invalid("action");
      if(typeof count!=="number"||!Number.isInteger(count)||count<0||count>500||
        (!batch&&(action==="FLAG"?count!==0:!count)))invalid("copies");
      if(typeof match!=="string"||!/^"[1-9]\d{0,9}"$/.test(match))invalid("If-Match");
      const reason=note(body.reason,"reason",240),sample=body.sample;
      if(sample!==undefined&&(typeof sample!=="string"||!/^[!-~]{1,48}$/.test(sample)))invalid("sample");
      await this.checkReceipt(ctx,receipt);
      await tx.query(`SELECT l.id FROM receipt_lines l JOIN catalog_variants v ON v.tenant_id=l.tenant_id AND v.id=l.variant_id
        JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
        WHERE l.tenant_id=$1 AND l.receipt_id=$2 AND l.id=$3 FOR UPDATE OF l FOR SHARE OF v,p`,[tenant,receipt,lineId]);
      const line=(await this.balances(ctx,receipt,lineId))[0];
      if(!line)throw new NotFoundException();
      const digest=(...parts:string[])=>mac(this.identity.keys.lookup,"grn-label",tenant,actor.membershipId,...parts).toString("hex");
      const command=digest(key),fingerprint=digest(receipt,lineId,match,JSON.stringify([action,batch,count,reason,sample]));
      const replay=(await tx.query<{id:string;fingerprint:string}>(`SELECT id,fingerprint FROM receipt_label_actions
        WHERE tenant_id=$1 AND member_id=$2 AND command_key=$3`,[tenant,actor.membershipId,command])).rows[0];
      if(replay){
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        return {actionId:replay.id,line,replayed:true};
      }
      if(match!=='"'+line.version+'"'||(batch?batch!==line.batchId:line.pending))
        conflict("LABEL_CONFLICT","Reload labels and check the pending batch.");
      if(action==="FLAG"?line.code:(!line.code&&(!batch||count)))
        conflict("LABEL_CHANGED","Check the current variant barcode before continuing.");
      if(batch?count>line.pending:BigInt(count)>BigInt(action==="REPRINT"?line.confirmed:line.remaining))
        reject("copies","Check the accepted and outstanding quantities.");
      if((action==="REPRINT"||batch&&count<line.pending)&&!reason)reject("reason","Explain the shortfall or replacement.");
      if(action!=="FLAG"&&count && sample?.toUpperCase()!==line.code?.toUpperCase())
        reject("sample","The sample must match the current variant barcode.");
      const actionId=randomUUID();
      await tx.query(`INSERT INTO receipt_label_actions(tenant_id,line_id,id,version,batch_id,action,copies,code,
        member_id,user_id,command_key,fingerprint,evidence) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [tenant,lineId,actionId,line.version,batch,action,count,line.code??"",actor.membershipId,actor.userId,command,fingerprint,
        seal(this.identity.keys.sealing,"grn-label:"+tenant+":"+actionId,{reason})]);
      return {actionId,line:(await this.balances(ctx,receipt,lineId))[0]!,replayed:false};
    });
  }
}
