import { ForbiddenException,NotFoundException } from "@nestjs/common";
import { identifier } from "../catalog-products/model.js";
import { invalid,PaginationPipe } from "../http/contract.js";
import { mac,equal } from "../owner-auth/crypto.js";
import { clock,closed } from "./reservation-model.js";
import { AdjustmentAccess } from "./adjustment-access.js";
import type { Auth,Binding,Kind,Row,Session } from "./adjustment-model.js";
import { scopeOf,scopeValues,kinds } from "./adjustment-model.js";
import { decimal,scaled } from "./model.js";
import { effect,lots,sources } from "./adjustment-sources.js";

type PageType="positions"|"sources"|"requests"|"quarantine"|"journal";
const options={
  positions:[],sources:["kind"],requests:["kind","status"],quarantine:[],journal:["adjustmentId"],
};
export class AdjustmentRead extends AdjustmentAccess {
  protected async review(ctx:Session,p:Binding,row:Row,at:Date,
    locked:Awaited<ReturnType<AdjustmentAccess["lock"]>>,checked?:Awaited<ReturnType<AdjustmentAccess["inspect"]>>,
    snapshot?:Awaited<ReturnType<AdjustmentAccess["position"]>>){
    const rights=checked??await this.inspect(ctx,p,row);
    const {item}=locked;
    const {position}=snapshot??await this.position(ctx,p,locked,at);
    const {effect:impact}=await effect(ctx,row);
    const pending=row.status==="PENDING";
    const result={...scopeOf(row),id:row.id,sku:item.sku,branchLabel:p.branchLabel,locationLabel:p.locationLabel,
      reference:row.reference,unit:row.unit,quantity:decimal(scaled(row.quantity)),kind:row.kind,reasonCode:row.reason_code,
      status:row.status,version:row.version,requiresReview:row.requires_review,submittedAt:row.submitted_at.toISOString(),
      resolvedAt:row.resolved_at?.toISOString()??null,decisionReason:row.decision_reason,effect:impact,
      canApprove:pending && rights.approve && this.policy.accepting(ctx.tenant) && position.status!=="MISMATCH",
      canReject:pending && rights.reject,canCancel:pending && rights.cancel,checkedAt:at.toISOString()};
    const tag='"'+mac(this.ledger.policy.key,"adjustment-review",ctx.tenant,ctx.actor.membershipId,ctx.actor.auth.revision,
      JSON.stringify([row.id,row.version,row.source_ref,position,impact,rights,p.verifiedErrors.includes(row.source_ref),
        p.inspected.find(s=>s.id===row.source_ref)])).toString("hex")+'"';
    return {tag,result,rights,position};
  }

  detail(auth:Auth,target:string){
    return this.scoped(auth,async ctx=>{
      const row=await this.record(ctx,identifier(target,"id",true));
      const p=await this.binding(ctx,scopeOf(row));
      const locked=await this.lock(ctx,p);
      const {tag,result}=await this.review(ctx,p,row,await clock(ctx.tx),locked);
      return {tag,result};
    });
  }

  list(auth:Auth,type:PageType,query:Record<string,unknown>){
    const {branchId,locationId,variantId,kind,status,adjustmentId,...page}=closed(query,
      ["branchId","locationId","variantId","limit","cursor",...options[type]]);
    const {limit,cursor}=new PaginationPipe().transform(page);
    const scope=[branchId,locationId,variantId];
    const required=type==="sources"?3:type==="quarantine"||type==="journal"?2:0;
    scope.forEach((id,i)=>{if(id!==undefined || i<required) identifier(id,["branchId","locationId","variantId"][i]!,true);});
    if(adjustmentId!==undefined) identifier(adjustmentId,"adjustmentId",true);
    if(kind!==undefined && !kinds.includes(kind as Kind)) invalid("kind");
    if(type==="sources" && (!kind || kind==="QUARANTINE")) invalid("kind");
    if(status!==undefined && (typeof status!=="string" || !["PENDING","POSTED","REJECTED","CANCELLED"].includes(status))) invalid("status");
    return this.scoped(auth,async ctx=>{
      const {actor,tx,tenant}=ctx;
      const visible=(await this.bindings(ctx,type!=="requests")).filter(p=>
        (!branchId || p.branchId===branchId) && (!locationId || p.locationId===locationId) && (!variantId || p.variantId===variantId));
      if(!visible.length && scope.some(Boolean)) throw new NotFoundException();
      const binding=JSON.stringify([tenant,actor.membershipId,auth.revision,type,...scope,kind,status,adjustmentId,
        visible.map(p=>[p.locationId,p.variantId,p.version])]);
      const encode=(id:string)=>Buffer.from(id+"."+mac(this.ledger.policy.key,"adjustment-page",binding,id).toString("hex")).toString("base64url");
      const after=cursor?Buffer.from(cursor,"base64url").toString().split(".")[0]:undefined;
      if(cursor && (!after || !equal(Buffer.from(encode(after)),Buffer.from(cursor))))invalid("cursor");
      const at=await clock(tx);
      function pageOf<T>(items:T[],key:(t:T)=>string){
        return {items:items.slice(0,limit),checkedAt:at.toISOString(),nextCursor:items.length>limit?encode(key(items[limit-1]!)):null};
      }
      if(type==="positions"){
        const rows=[];
        const key=(p:{locationId:string;variantId:string})=>p.locationId+p.variantId;
        for(const p of visible.filter(p=>!after||key(p)>after).sort((a,b)=>key(a)<key(b)?-1:1).slice(0,limit+1)){
          const locked=await this.lock(ctx,p);
          rows.push((await this.position(ctx,p,locked,at)).position);
        }
        return pageOf(rows,key);
      }
      if(type==="sources"){
        const p=visible[0]!;
        const {config}=await this.lock(ctx,p);
        return pageOf(await sources(ctx,p,config,kind as Kind,after,limit+1),s=>s.id);
      }
      if(type==="requests"){
        const ids=await tx.query<{id:string}>(`SELECT id FROM adjustments WHERE tenant_id=$1
          AND (branch_id,location_id,variant_id) IN (SELECT * FROM unnest($2::uuid[],$3::uuid[],$4::uuid[]))
          AND ($5::text IS NULL OR kind=$5) AND ($6::text IS NULL OR status=$6)
          AND ($7::uuid IS NULL OR (submitted_at,id)<(SELECT submitted_at,id FROM adjustments WHERE tenant_id=$1 AND id=$7))
          ORDER BY submitted_at DESC,id DESC LIMIT $8`,[tenant,visible.map(p=>p.branchId),visible.map(p=>p.locationId),
          visible.map(p=>p.variantId),kind,status,after,limit+1]);
        // A page may contain many decisions on one hot position. Reuse its locked replay only inside this transaction.
        const snapshot=async(p:Binding)=>{
          const locked=await this.lock(ctx,p);
          return {locked,stock:await this.position(ctx,p,locked,at)};
        };
        const positions=new Map<Binding,Awaited<ReturnType<typeof snapshot>>>();
        const rows=[];
        for(const {id} of ids.rows){
          const row=await this.record(ctx,id);
          const p=visible.find(p=>p.locationId===row.location_id && p.variantId===row.variant_id);
          if(!p) throw new ForbiddenException();
          const current=positions.get(p)??await snapshot(p);
          positions.set(p,current);
          rows.push((await this.review(ctx,p,row,at,current.locked,undefined,current.stock)).result);
        }
        return pageOf(rows,r=>r.id);
      }
      const items:Array<{id:string} & ({postedAt:Date}|{receivedAt:Date}) & Record<string,unknown>>=[];
      for(const p of visible){
        const {item}=await this.lock(ctx,p);
        const scope={branchId:p.branchId,locationId:p.locationId,variantId:p.variantId,sku:item.sku};
        if(type==="quarantine"){
          for(const l of await lots(ctx,p,undefined,after,limit+1)){
            items.push({...scope,id:l.id,intakeAdjustmentId:l.intakeAdjustmentId,unit:l.unit,condition:l.condition,
              received:l.received,remaining:l.remaining,receivedAt:l.receivedAt});
          }
        }else{
          const entries=await tx.query<{id:string;postedAt:Date}>(`SELECT e.id,e.adjustment_id AS "adjustmentId",
            e.stock_movement_id AS "movementId",e.quarantine_id AS "quarantineId",e.reverses_entry_id AS "reversesEntryId",
            a.kind,a.reason_code AS "reasonCode",a.reference,e.unit,trim_scale(e.signed_sellable)::text AS "signedSellable",
            trim_scale(e.signed_quarantine)::text AS "signedQuarantine",e.occurred_at AS "occurredAt",e.posted_at AS "postedAt"
            FROM adjustment_entries e JOIN adjustments a ON a.tenant_id=e.tenant_id AND a.id=e.adjustment_id
            WHERE e.tenant_id=$1 AND e.branch_id=$2 AND e.location_id=$3 AND e.variant_id=$4
            AND ($5::uuid IS NULL OR e.adjustment_id=$5)
            AND ($6::uuid IS NULL OR (e.posted_at,e.id)<(SELECT posted_at,id FROM adjustment_entries WHERE tenant_id=$1 AND id=$6))
            ORDER BY e.posted_at DESC,e.id DESC LIMIT $7`,[...scopeValues(tenant,p),adjustmentId,after,limit+1]);
          for(const e of entries.rows)items.push({...scope,...e});
        }
      }
      const time=(x:typeof items[number])=>(x.postedAt instanceof Date?x.postedAt:x.receivedAt as Date).getTime();
      return pageOf(items.sort((a,b)=>time(b)-time(a)||b.id.localeCompare(a.id)),r=>r.id);
    });
  }
}
