import { randomUUID } from "node:crypto";
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { apiTelemetry } from "../observability.js";
import { invalid, requireMatchingFingerprint } from "../http/contract.js";
import { conflict } from "../catalog-products/model.js";
import { uuid } from "../owner-auth/crypto.js";
import { closed } from "./reservation-model.js";
import { decimal, scaled } from "./model.js";
import { events,id,inputs,plan,quantity,stale } from "./transfer-model.js";
import type { Action,Auth,Context,Entry,Header,Route,State } from "./transfer-model.js";
import { TransferRead } from "./transfer-read.js";

const fields:Record<Action,string[]>={
  REQUEST:["routeId","policyVersion","lines"],APPROVE:[],PICK:[],DISPATCH:[],RECEIVE:["deliveryRef","lines","reason"],
  CANCEL:["returnedToShelf","reason"],EXCEPTION:["lines","reason"],RESOLVE:["reason"]
};
type Meta={digest:string;fingerprint:string;request:string;command:string};
export class StockTransfers extends TransferRead {
  write(auth:Auth,action:Action,raw:unknown,key:string,request:string,target?:string,tag?:string){
    const data=closed(raw,action==="REQUEST"?fields.REQUEST:["expectedVersion",...fields[action]]);
    if(target!==undefined) id(target);
    if(action!=="REQUEST"&&(!Number.isSafeInteger(data.expectedVersion)||Number(data.expectedVersion)<1)) invalid("expectedVersion");
    const stable=JSON.stringify(raw,(_key,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
      Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
    return this.scoped(auth,async ctx=>{
      const {tenant,tx,member,user}=ctx;
      const m={digest:this.sign("key",tenant,key),fingerprint:this.sign("command",tenant,member,user,action,target,stable,tag),
        request:uuid.test(request)?request:randomUUID(),command:randomUUID()};
      const loaded=target?await this.load(ctx,target,true):undefined;
      const a=loaded?.a??(await this.access(ctx,id(data.routeId,"routeId"),true))[0]!;
      const r=a.route;
      if(!a.actions.includes(action)||loaded&&!this.allowed(ctx,a,loaded.h,action)) throw new ForbiddenException();
      if(loaded){
        if(action==="CANCEL" && data.reason==="DECLINED" && !a.actions.includes("APPROVE")) throw new ForbiddenException();
        if(action==="CANCEL" && data.reason!=="DECLINED" && !ctx.owner && loaded.h.requester_user!==user) throw new ForbiddenException();
        if(action==="APPROVE"||action==="RESOLVE"||data.reason==="DECLINED") await this.checker(ctx,loaded.h,loaded.lines,member);
      }
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[m.digest]);
      const previous=(await tx.query<{receipt:object;fingerprint:string}>(
        "SELECT receipt,fingerprint FROM transfer_commands WHERE tenant_id=$1 AND key_digest=$2",[tenant,m.digest])).rows[0];
      if(previous){
        requireMatchingFingerprint(previous.fingerprint,m.fingerprint);
        apiTelemetry.signal("inventory.transfer_replay","ok");
        return previous.receipt;
      }
      if(!this.policy.accepting(tenant)) throw new ServiceUnavailableException();
      if(!loaded) return this.create(ctx,r,data,m);
      const {h,lines}=loaded;
      if(h.policy_version!==r.policyVersion) stale();
      const change=plan(action,h,lines,data);
      if(action==="PICK"||action==="DISPATCH"){
        if(!h.approver||!r.grants[h.approver]?.includes("APPROVE")) throw new ForbiddenException();
        await this.checker(ctx,h,lines,h.approver);
      }
      const {rows,at}=await this.snapshots(ctx,r,lines.map(l=>l.variant_id));
      if(["APPROVE","PICK","DISPATCH","RECEIVE","RESOLVE"].includes(action)&&tag!==this.tag(ctx,h,rows)) stale();
      for(const l of lines){
        const s=rows.find(row=>row.variantId===l.variant_id)!;
        if(s.unit!==l.unit||s.scale!==l.scale||s.onePiece!==l.one_piece||s.sku!==l.sku_snapshot||
          s.source.available===null||s.destination.available===null) conflict("STOCK_MISMATCH","Stock needs review.");
        if((action==="APPROVE"||action==="PICK")&&scaled(s.source.available)<scaled(l.requested))
          conflict("INSUFFICIENT_STOCK","Review the available stock before picking.");
      }
      if(change.delivery&&(await tx.query("SELECT id FROM transfer_commands WHERE tenant_id=$1 AND transfer_id=$2 AND delivery_ref=$3",
        [tenant,h.id,change.delivery])).rows.length) conflict("DUPLICATE_DELIVERY","This delivery is already recorded.");
      await tx.query(`UPDATE stock_transfers SET state=$3,version=version+1,updated_at=$4,
        finalized_at=CASE WHEN $3 IN ('CANCELLED','RECEIVED') THEN $4::timestamptz ELSE NULL END WHERE tenant_id=$1 AND id=$2`,
      [tenant,h.id,change.state,at]);
      const receipt=await this.record(ctx,r,h.id,h.version+1,change.state,action,m,at,String(data.reason??action),change.delivery);
      for(const entry of change.entries){
        const snapshot=rows.find(row=>row.variantId===entry.line.variant_id)!;
        await this.post(ctx,r,h,m,entry,at,(entry.kind==="OUT"?snapshot.source:snapshot.destination).version!);
      }
      return receipt;
    });
  }

  private async create(ctx:Context,r:Route,data:Record<string,unknown>,m:Meta){
    if(data.policyVersion!==r.policyVersion) stale();
    const lines=inputs(data.lines,["quantity"],"variantId",r.maxLines);
    const {rows,at}=await this.snapshots(ctx,r,lines.map(l=>l.ref));
    const key=randomUUID();
    await ctx.tx.query(`INSERT INTO stock_transfers(tenant_id,id,route_id,source_branch_id,source_location_id,destination_branch_id,
      destination_location_id,requester_id,requester_user,state,policy_version,version,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'REQUESTED',$10,1,$11,$11)`,
    [ctx.tenant,key,r.id,r.source.branchId,r.source.locationId,r.destination.branchId,r.destination.locationId,ctx.member,ctx.user,r.policyVersion,at]);
    for(const line of lines){
      const row=rows.find(s=>s.variantId===line.ref)!;
      const q=quantity(line.input.quantity,row.scale);
      if(!q) invalid("quantity");
      if(row.source.available===null) conflict("STOCK_MISMATCH","Stock needs review.");
      if(q>scaled(row.source.available)) conflict("INSUFFICIENT_STOCK","Choose an available quantity.");
      await ctx.tx.query(`INSERT INTO transfer_lines(tenant_id,id,transfer_id,variant_id,sku_snapshot,unit,scale,one_piece,requested)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[ctx.tenant,randomUUID(),key,line.ref,row.sku,row.unit,row.scale,row.onePiece,decimal(q)]);
    }
    return this.record(ctx,r,key,1,"REQUESTED","REQUEST",m,at,"REQUEST",null);
  }

  private async record(ctx:Context,r:Route,key:string,version:number,state:State,action:Action,m:Meta,at:Date,reason:string,delivery:string|null){
    const {tx,tenant,member,user}=ctx;
    const result={transferId:key,commandId:m.command,version,state,occurredAt:at.toISOString()};
    const event=randomUUID();
    const branchId=(["RECEIVE","EXCEPTION","RESOLVE"].includes(action)?r.destination:r.source).branchId;
    await tx.query(`INSERT INTO transfer_commands(tenant_id,id,transfer_id,member_id,user_id,request_id,event_id,action,reason,delivery_ref,
      key_digest,fingerprint,prior_version,resulting_version,receipt,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [tenant,m.command,key,member,user,m.request,event,action,reason,delivery,m.digest,m.fingerprint,version-1,version,result,at]);
    await this.ledger.audit.append(tx,{tenantId:tenant,branchId,resourceId:key,requestId:m.request,sourceVersion:version,
      action:`TRANSFER_${action}`,reason:action==="REQUEST"?"CREATED":"UPDATED",actor:{kind:"MEMBER",memberId:member,userId:user},
      changes:[{field:"version",before:version===1?null:version-1,after:version}]},true);
    await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,aggregate_id,
      aggregate_version,correlation_id,causation_id,payload,consumer) VALUES($1,$2,$3,$4,1,'STOCK_TRANSFER',$5,$6,$7,$8,$9,'transfer-verification')`,
    [event,tenant,branchId,"inventory.transfer_"+events[action],key,version,m.request,m.command,{transferId:key,action,state,version}]);
    apiTelemetry.signal("inventory.transfer","ok");
    return result;
  }

  private async post(ctx:Context,r:Route,h:Header,m:Meta,entry:Entry,at:Date,expectedVersion:number){
    const {line,kind,quantity}=entry;
    const {branchId,locationId}=kind==="OUT"?r.source:r.destination;
    const ref=randomUUID();
    const movement=kind==="OUT"||kind==="ACCEPTED"?await this.ledger.post(ctx.tx,
      {tenantId:ctx.tenant,membershipId:ctx.member,userId:ctx.user},
      {branchId,locationId,variantId:line.variant_id,expectedVersion,reference:"TRF/"+ref.toUpperCase(),
        operation:kind==="OUT"?"ISSUE":"RECEIPT",quantity},this.sign("posting",ref),m.request,undefined,{transferEntryId:ref,at}):null;
    await ctx.tx.query(`INSERT INTO transfer_entries(tenant_id,id,transfer_id,line_id,command_id,branch_id,location_id,variant_id,movement_id,kind,quantity)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[ctx.tenant,ref,h.id,line.id,m.command,branchId,locationId,line.variant_id,movement?.id,kind,quantity]);
  }
}
