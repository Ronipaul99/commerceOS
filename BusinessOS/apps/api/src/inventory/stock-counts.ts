import { apiTelemetry } from "../observability.js";
import { randomUUID } from "node:crypto";
import { uuid } from "../owner-auth/crypto.js";
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { conflict, reject } from "../catalog-products/model.js";
import { invalid, requireMatchingFingerprint } from "../http/contract.js";
import type { Reason } from "../audit-history/capture.js";
import { CountRead } from "./count-read.js";
import { clock } from "./reservation-model.js";
import { countId, countMismatch, countQuantity, isStale, isTerminal, parseCountCommand, parseCreate, stateChanged } from "./count-model.js";
import type { CountAction, CountAuth, CountContext, CountLine, CountRow, CountState, CountViewer } from "./count-model.js";
import type { CountLocation } from "./count-policy.js";
import { decimal, scaled } from "./model.js";

type Command = { digest: string; fingerprint: string; request: string };
const auditActions = {START:"COUNT_START",SUBMIT:"COUNT_SUBMIT",RECOUNT:"COUNT_RECOUNT",POST:"COUNT_POST",CANCEL:"COUNT_CANCEL"} as const;
type CountReason = Reason;

export class StockCounts extends CountRead {
  private command(ctx:CountContext,key:string,request:string,intent:unknown):Command {
    return {request:uuid.test(request)?request:randomUUID(),digest:this.signed("count-key",ctx.tenant,key),
      fingerprint:this.signed("count-command",ctx.tenant,ctx.member,ctx.user,intent)};
  }

  private async replay(ctx:CountContext,command:Command) {
    const previous=(await ctx.tx.query<{fingerprint:string;receipt:object}>(
      "SELECT fingerprint,receipt FROM stock_count_commands WHERE tenant_id=$1 AND key_digest=$2",[ctx.tenant,command.digest])).rows[0];
    if(previous) {
      requireMatchingFingerprint(previous.fingerprint,command.fingerprint);
      apiTelemetry.signal("inventory.count_replay","ok");
    }
    return previous?.receipt;
  }

  private async receipt(ctx:CountContext,row:CountRow,command:Command,action:CountAction,reason:CountReason,at:Date,lineId?:string) {
    const result={countId:row.id,state:row.state,round:row.round,version:row.version,recordedAt:at.toISOString(),lineId:lineId??null};
    const event=action==="SAVE"?null:randomUUID();
    await ctx.tx.query(`INSERT INTO stock_count_commands(tenant_id,count_id,version,round,request_id,event_id,actor_id,actor_user,
      action,reason,key_digest,fingerprint,committed_at,receipt)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [ctx.tenant,row.id,row.version,row.round,command.request,event,ctx.member,ctx.user,action,reason,command.digest,command.fingerprint,at,result]);
    if(action==="SAVE") { apiTelemetry.signal("inventory.count_save","ok"); return result; }
    await this.ledger.audit.append(ctx.tx,{tenantId:ctx.tenant,branchId:row.branch_id,resourceId:row.id,
      requestId:command.request,sourceVersion:row.version,action:auditActions[action],reason,
      actor:{kind:"MEMBER",memberId:ctx.member,userId:ctx.user},
      changes:[{field:"status",before:null,after:row.state},{field:"version",before:row.version===1?null:row.version-1,after:row.version}]},true);
    const effect={countId:row.id,round:row.round,state:row.state};
    await ctx.tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,
      aggregate_type,aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
      VALUES($1,$2,$3,$4,1,'STOCK_COUNT',$5,$6,$7,$5,$8,'count-verification')`,
    [event,ctx.tenant,row.branch_id,"inventory.count_"+action.toLowerCase(),row.id,row.version,command.request,effect]);
    if(action==="POST") apiTelemetry.signal("inventory.count_post","ok");
    return result;
  }

  private async snapshots(ctx:CountContext,p:CountLocation,mode:CountRow["mode"],variants:string[],at:Date) {
    const available=await this.roster(ctx,p,undefined,mode==="FULL"?p.maxLines+1:undefined,mode==="CYCLE"?variants:undefined);
    const roster=mode==="FULL"?available.map(item=>item.id):variants;
    if(!roster.length) reject("variantIds","Choose at least one stock-tracked item.");
    if(roster.length>p.maxLines) reject("variantIds","This count exceeds the location limit of "+p.maxLines+" items. Choose a smaller cycle count.");
    if(roster.some(id=>!available.some(item=>item.id===id))) throw new NotFoundException();
    const snapshots=await this.current(ctx,p,roster,at);
    if(snapshots.some(s=>s.damage!=="0")) conflict("COUNT_DAMAGE_PENDING","Resolve pending damage for the selected stock before counting.");
    return snapshots;
  }

  private async buildRound(ctx:CountContext,row:CountRow,at:Date,items:Awaited<ReturnType<StockCounts["snapshots"]>>) {
    await ctx.tx.query(`INSERT INTO stock_count_lines(tenant_id,count_id,round,branch_id,location_id,id,variant_id,
      sku,unit,scale,one_piece,expected,stock_version,quarantine_version,snapshot_at)
      SELECT $1,$2,$3,$4,$5,gen_random_uuid(),item.id,item.sku,item.unit,item.scale,item."onePiece",
        item."onHand",item."stockVersion",item."quarantineVersion",$6
      FROM jsonb_to_recordset($7) AS item(id uuid,sku text,unit text,scale int,"onePiece" boolean,
        "onHand" numeric,"stockVersion" int,"quarantineVersion" int)`,
    [ctx.tenant,row.id,row.round,row.branch_id,row.location_id,at,JSON.stringify(items.map(item=>({id:item.id,sku:item.sku,unit:item.unit,scale:item.scale,onePiece:item.onePiece,onHand:item.onHand,
      stockVersion:item.stockVersion,quarantineVersion:item.quarantineVersion})))]);
  }

  create(auth:CountAuth,body:unknown,key:string,request:string) {
    const input=parseCreate(body);
    return this.scoped(auth,async ctx=>{
      if(!ctx.owner || !ctx.elevated) throw new ForbiddenException();
      const p=this.binding(ctx,input.branchId,input.locationId);
      await this.ledger.check(ctx.tx,ctx.tenant,p.branchId,p.locationId,true);
      const command=this.command(ctx,key,request,["START",input]);
      const previous=await this.replay(ctx,command);
      if(previous) return previous;
      if(!this.policy.accepting(ctx.tenant)) throw new ServiceUnavailableException();
      if(input.policy!==p.policyVersion) return isStale();
      const candidates=await this.activeCounters(ctx,p);
      const counter=candidates.find(c=>c.id===input.counter);
      const verifier=candidates.find(c=>c.id===input.verifier);
      if(!counter || p.secondCount!==(input.verifier!==null) || p.secondCount&&!verifier || counter.user===verifier?.user ||
        counter.user===ctx.user || verifier?.user===ctx.user) reject("counterMembershipId","Choose distinct, currently assigned counters.");
      const at=await clock(ctx.tx);
      const snapshot=await this.snapshots(ctx,p,input.mode,input.ids,at);
      const row=(await ctx.tx.query<CountRow>(`INSERT INTO stock_counts(tenant_id,id,branch_id,location_id,mode,state,
        round,version,policy_version,creator_id,creator_user,counter_id,counter_user,verifier_id,verifier_user,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,'OPEN',1,1,$6,$7,$8,$9,$10,$11,$12,$13,$13)
        ON CONFLICT(tenant_id,location_id) WHERE finalized_at IS NULL DO NOTHING RETURNING *`,
      [ctx.tenant,randomUUID(),p.branchId,p.locationId,input.mode,p.policyVersion,ctx.member,ctx.user,
        counter.id,counter.user,verifier?.id??null,verifier?.user??null,at])).rows[0];
      if(!row) conflict("COUNT_STATE_CHANGED","A count is already open for this location.");
      await this.buildRound(ctx,row,at,snapshot);
      return this.receipt(ctx,row,command,"START","CREATED",at);
    });
  }

  private async update(ctx:CountContext,row:CountRow,state:CountState,at:Date,round=row.round,policy=row.policy_version) {
    const next=(await ctx.tx.query<CountRow>(`UPDATE stock_counts SET state=$3,round=$4,version=version+1,
      policy_version=$5,updated_at=$6,finalized_at=$7 WHERE tenant_id=$1 AND id=$2 AND version=$8 RETURNING *`,
    [ctx.tenant,row.id,state,round,policy,at,isTerminal(state)?at:null,row.version])).rows[0];
    if(!next) return stateChanged();
    return next;
  }

  private requireActor(ctx:CountContext,view:CountViewer,action:Exclude<CountAction,"START">) {
    if(action==="CANCEL" && view==="OWNER" && ctx.elevated) return;
    if((action==="POST"||action==="RECOUNT") && view==="SUPERVISOR") return;
    if((action==="SUBMIT"||action==="SAVE") && (view==="COUNTER"||view==="VERIFIER")) return;
    throw new ForbiddenException();
  }

  async change(auth:CountAuth,idInput:unknown,action:Exclude<CountAction,"START">,input:unknown,
    key:string,request:string,tag?:string,lineInput?:unknown) {
    const id=countId(idInput), lineId=action==="SAVE"?countId(lineInput,"lineId"):undefined;
    const body=parseCountCommand(action,input);
    if(action==="POST" && !/^"[0-9a-f]{64}"$/.test(tag??"")) invalid("If-Match");
    return this.scoped(auth,async ctx=>{
      const row=await this.record(ctx,id,true);
      const p=this.binding(ctx,row.branch_id,row.location_id);
      const view=await this.viewAs(ctx,p,row);
      this.requireActor(ctx,view,action);
      await this.ledger.check(ctx.tx,ctx.tenant,p.branchId,p.locationId,action!=="CANCEL");
      const lines=await this.lines(ctx,row);
      const command=this.command(ctx,key,request,[action,id,lineId,body,tag]);
      const previous=await this.replay(ctx,command);
      if(previous) {
        if(action==="POST" && !await this.authority(ctx,row,lines)) throw new ForbiddenException();
        return previous;
      }
      if(row.version!==body.expectedVersion || isTerminal(row.state)) return stateChanged();
      if(!this.policy.accepting(ctx.tenant) && action!=="CANCEL") throw new ServiceUnavailableException();
      const at=await clock(ctx.tx);
      switch(action) {
        case "CANCEL": return this.receipt(ctx,await this.update(ctx,row,"CANCELLED",at),command,action,body.reason as Reason,at);
        case "RECOUNT": {
          if(!["IN_REVIEW","NEEDS_RECOUNT"].includes(row.state)) return stateChanged();
          const counters=await this.activeCounters(ctx,p);
          if(p.secondCount!==(row.verifier_id!==null) || !counters.some(c=>c.id===row.counter_id && c.user===row.counter_user)
            || row.verifier_id!==null && !counters.some(c=>c.id===row.verifier_id && c.user===row.verifier_user)) return isStale();
          const snapshot=await this.snapshots(ctx,p,row.mode,lines.map(l=>l.variant_id),at);
          const next=await this.update(ctx,row,"OPEN",at,row.round+1,p.policyVersion);
          await this.buildRound(ctx,next,at,snapshot);
          return this.receipt(ctx,next,command,action,body.reason as Reason,at);
        }
        case "POST": return this.approve(ctx,p,row,lines,at,command,tag!);
        case "SAVE": {
          if((view==="COUNTER"?"OPEN":"SECOND_COUNT")!==row.state) return stateChanged();
          if(p.policyVersion!==row.policy_version) return isStale();
          const line=lines.find(l=>l.id===lineId);
          if(!line) throw new NotFoundException();
          const quantity=countQuantity(body.quantity,line.scale,line.one_piece);
          const fields=view==="COUNTER"?"counted=$3,counted_at=$4":"verified=$3,verified_at=$4";
          await ctx.tx.query("UPDATE stock_count_lines SET "+fields+" WHERE tenant_id=$1 AND id=$2",[ctx.tenant,line.id,quantity,at]);
          return this.receipt(ctx,await this.update(ctx,row,row.state,at),command,action,"UPDATED",at,line.id);
        }
        case "SUBMIT": {
          if((view==="COUNTER"?"OPEN":"SECOND_COUNT")!==row.state) return stateChanged();
          if(p.policyVersion!==row.policy_version) return isStale();
          const verifying=view==="VERIFIER";
          if(!lines.length || lines.some(l=>(verifying?l.verified:l.counted)===null))
            conflict("COUNT_INCOMPLETE","Save every quantity before submitting the count.");
          const disagreement=verifying && lines.some(l=>scaled(l.counted!)!==scaled(l.verified!));
          const status=disagreement?"NEEDS_RECOUNT":!verifying&&row.verifier_id?"SECOND_COUNT":"IN_REVIEW";
          return this.receipt(ctx,await this.update(ctx,row,status,at),command,action,disagreement?"TALLY_MISMATCH":"UPDATED",at);
        }
      }
    });
  }

  private async approve(ctx:CountContext,p:CountLocation,row:CountRow,lines:CountLine[],at:Date,command:Command,tag:string) {
    if(row.state!=="IN_REVIEW") return stateChanged();
    const review=await this.comparison(ctx,p,row,lines,at);
    if(!review.canApprove) throw new ForbiddenException();
    if(review.tag!==tag || review.policyChanged || review.assignmentChanged || review.rosterChanged || review.rows.some(l=>l.changed)) {
      apiTelemetry.signal("inventory.count_stale","denied");
      return isStale();
    }
    if(review.rows.some(l=>l.commitmentBlocked)) {
      apiTelemetry.signal("inventory.count_commitment","denied");
      conflict("INSUFFICIENT_STOCK","Review active commitments and pending damage before posting.");
    }
    if(review.rows.some(l=>l.pieceBlocked)) conflict("ONE_PIECE_LIMIT","This piece is already recorded at another location or in quarantine.");
    for(const line of lines) {
      const delta=scaled(line.counted!)-scaled(line.expected);
      if(delta===0n) continue;
      const reference="COUNT/"+line.id.toUpperCase();
      const movement=await this.ledger.post(ctx.tx,{tenantId:ctx.tenant,membershipId:ctx.member,userId:ctx.user},
        {branchId:p.branchId,locationId:p.locationId,variantId:line.variant_id,expectedVersion:line.stock_version,
          reference,operation:delta<0n?"ISSUE":"RECEIPT",quantity:decimal(delta<0n?-delta:delta)},
        reference,command.request,undefined,{countLineId:line.id,at});
      if(scaled(movement.signedQuantity)!==delta) return countMismatch();
      await ctx.tx.query("UPDATE stock_count_lines SET movement_id=$3 WHERE tenant_id=$1 AND id=$2",[ctx.tenant,line.id,movement.id]);
    }
    return this.receipt(ctx,await this.update(ctx,row,"POSTED",at),command,"POST","UPDATED",at);
  }
}
