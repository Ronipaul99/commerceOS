import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { invalid, PaginationPipe } from "../http/contract.js";
import { canonicalQuantity } from "../role-administration/policy.js";
import { clock, closed } from "./reservation-model.js";
import { CountAccess } from "./count-access.js";
import type { CountAuth, CountContext, CountLine, CountRow, CountViewer } from "./count-model.js";
import type { CountLocation } from "./count-policy.js";
import { barcodeQuery } from "../catalog-products/model.js";
import { countId, isStale, stateChanged, states } from "./count-model.js";
import { decimal, scaled } from "./model.js";

export class CountRead extends CountAccess {
  protected basic(p:CountLocation,row:CountRow,view:CountViewer) {
    return {id:row.id,mode:row.mode,state:row.state,branchId:p.branchId,locationId:p.locationId,
      branchLabel:p.branchLabel,locationLabel:p.locationLabel,round:row.round,version:row.version,view,
      updatedAt:row.updated_at.toISOString()};
  }

  protected async authority(ctx:CountContext,row:CountRow,lines:CountLine[]) {
    const totals = new Map<string,bigint>();
    for(const line of lines) {
      if(line.counted===null) return false;
      const delta=scaled(line.counted)-scaled(line.expected);
      totals.set(line.unit,(totals.get(line.unit)??0n)+(delta<0n?-delta:delta));
    }
    for(const [unitCode,total] of totals) {
      if(total===0n) continue;
      const quantity=decimal(total);
      if(!canonicalQuantity(quantity) || !await this.roles.stockChecker(ctx.tx,ctx.tenant,ctx.member,row.branch_id,{
        makerId:row.counter_user,quantity,unitCode})) return false;
    }
    return true;
  }

  protected async comparison(ctx:CountContext,p:CountLocation,row:CountRow,lines:CountLine[],at:Date) {
    const ids=lines.map(l=>l.variant_id);
    const roster=await this.roster(ctx,p,undefined,row.mode==="FULL"?ids.length+1:undefined,row.mode==="CYCLE"?ids:undefined);
    const rosterChanged=ids.some(id=>!roster.some(r=>r.id===id)) ||
      (row.mode==="FULL" && roster.length!==ids.length);
    const policyChanged=p.policyVersion!==row.policy_version || p.secondCount!==(row.verifier_id!==null) || lines.length>p.maxLines;
    const views=rosterChanged?[]:await this.current(ctx,p,ids,at);
    const rows=lines.map((line,index)=>{
      const now=views[index];
      const variance=line.counted===null?null:decimal(scaled(line.counted)-scaled(line.expected));
      const v=variance===null?0n:scaled(variance);
      const changed=!now || now.stockVersion!==line.stock_version || now.quarantineVersion!==line.quarantine_version
        || now.unit!==line.unit || now.scale!==line.scale || now.onePiece!==line.one_piece || now.sku!==line.sku;
      return {id:line.id,variantId:line.variant_id,sku:line.sku,unit:line.unit,expected:decimal(scaled(line.expected)),
        quantity:line.counted===null?null:decimal(scaled(line.counted)),
        verified:line.verified===null?null:decimal(scaled(line.verified)),variance,
        onHand:now?.onHand??null,held:now?.held??null,allocated:now?.allocated??null,available:now?.available??null,
        changed,commitmentBlocked:!!now && (now.damage!=="0" || scaled(now.available)+v<0n),
        pieceBlocked:!!now && line.one_piece && now.total+v>100000000n,movementId:line.movement_id};
    });
    const canApprove=await this.authority(ctx,row,lines);
    const counters=await this.activeCounters(ctx,p);
    const assignmentChanged=!counters.some(c=>c.id===row.counter_id && c.user===row.counter_user)
      || !!row.verifier_id && !counters.some(c=>c.id===row.verifier_id && c.user===row.verifier_user);
    const tag='"'+this.signed("count-review",ctx.tenant,ctx.member,ctx.auth.revision,row.id,row.round,row.version,
      p.policyVersion,policyChanged,rosterChanged,assignmentChanged,canApprove,rows)+'"';
    return {tag,rows,rosterChanged,policyChanged,assignmentChanged,canApprove};
  }

  private progress(lines:CountLine[],view:CountViewer,row:CountRow) {
    const verifying=view==="VERIFIER" || view!=="COUNTER" && row.state==="SECOND_COUNT";
    return {completed:lines.filter(l=>(verifying?l.verified:l.counted)!==null).length,total:lines.length};
  }

  lookupBarcode(auth:CountAuth,id:unknown,query:Record<string,unknown>) {
    const code=barcodeQuery(query);
    return this.scoped(auth,async ctx=>{
      const row=await this.record(ctx,countId(id));
      const p=this.binding(ctx,row.branch_id,row.location_id);
      const view=await this.viewAs(ctx,p,row);
      if(view!=="COUNTER" && view!=="VERIFIER") throw new ForbiddenException();
      if(row.state!==(view==="COUNTER"?"OPEN":"SECOND_COUNT")) return stateChanged();
      if(!this.policy.accepting(ctx.tenant) || row.policy_version!==p.policyVersion) return isStale();
      await this.ledger.check(ctx.tx,ctx.tenant,p.branchId,p.locationId,true);
      const item=await this.ledger.products.resolveActiveBarcode(ctx.tx,ctx.tenant,code);
      const lines=(await this.lines(ctx,row)).filter(line=>line.variant_id===item.variantId);
      const line=lines[0];
      if(!line || lines.length!==1) throw new NotFoundException();
      const unit=this.ledger.unit(ctx.tenant,{id:item.variantId,...item,active:true});
      if(item.sku!==line.sku || item.onePiece!==line.one_piece || unit.unit!==line.unit || unit.scale!==line.scale)
        return isStale();
      const own=view==="COUNTER"?line.counted:line.verified;
      const canTally=line.unit==="EA" && line.scale===0 && (!line.one_piece || scaled(own??"0")===0n);
      return {lineId:line.id,round:row.round,version:row.version,canTally};
    });
  }

  detail(auth:CountAuth,id:unknown) {
    return this.scoped(auth,async ctx=>{
      const row=await this.record(ctx,countId(id));
      const p=this.binding(ctx,row.branch_id,row.location_id);
      const view=await this.viewAs(ctx,p,row);
      await this.ledger.check(ctx.tx,ctx.tenant,p.branchId,p.locationId,false);
      const lines=await this.lines(ctx,row), at=await clock(ctx.tx);
      const status={...this.basic(p,row,view),...this.progress(lines,view,row),
        accepting:this.policy.accepting(ctx.tenant),checkedAt:at.toISOString()};
      if(view==="COUNTER"||view==="VERIFIER") {
        const verifier=view==="VERIFIER";
        return {tag:undefined,result:{...status,view,lines:lines.map(l=>{
          const quantity=verifier?l.verified:l.counted;
          return {id:l.id,sku:l.sku,unit:l.unit,scale:l.scale,quantity:quantity===null?null:decimal(scaled(quantity)),
            savedAt:(verifier?l.verified_at:l.counted_at)?.toISOString()??null};
        })}};
      }
      if(view==="SUPERVISOR" && ["IN_REVIEW","NEEDS_RECOUNT"].includes(row.state)) {
        const review=await this.comparison(ctx,p,row,lines,at);
        const {tag,...result}=review;
        return {tag,result:{...status,review:result}};
      }
      const posted=row.state==="POSTED"?lines.filter(l=>l.movement_id!==null).map(l=>({
        id:l.movement_id!,reference:"COUNT/"+l.id.toUpperCase(),sku:l.sku,variantId:l.variant_id,unit:l.unit,variance:decimal(scaled(l.counted!)-scaled(l.expected))
      })):[];
      return {tag:undefined,result:{...status,movements:posted}};
    });
  }

  options(auth:CountAuth,input:Record<string,unknown>) {
    const {branchId,locationId,...page}=closed(input,["branchId","locationId","limit","cursor"]);
    const {limit,cursor}=new PaginationPipe().transform(page);
    return this.scoped(auth,async ctx=>{
      if(!ctx.owner || !ctx.elevated) throw new ForbiddenException();
      if(branchId===undefined && locationId===undefined && cursor===undefined) {
        const locations=[];
        for(const p of this.locations(ctx)) {
          try { await this.ledger.check(ctx.tx,ctx.tenant,p.branchId,p.locationId,true); }
          catch(error) { if(error instanceof NotFoundException) continue; throw error; }
          locations.push({branchId:p.branchId,locationId:p.locationId,branchLabel:p.branchLabel,
            locationLabel:p.locationLabel,policyVersion:p.policyVersion,secondCount:p.secondCount,maxLines:p.maxLines});
        }
        return {locations,items:[],counters:[],nextCursor:null};
      }
      const p=this.binding(ctx,countId(branchId,"branchId"),countId(locationId,"locationId"));
      await this.ledger.check(ctx.tx,ctx.tenant,p.branchId,p.locationId,true);
      const token=this.cursor(ctx,cursor,["options",p.locationId,p.policyVersion]);
      const records=await this.roster(ctx,p,token.id,limit+1);
      const items=records.slice(0,limit).map(item=>({variantId:item.id,sku:item.sku,
        unit:this.ledger.unit(ctx.tenant,{...item,active:true,onePiece:false}).unit}));
      return {locations:[],items,counters:(await this.activeCounters(ctx,p)).map(c=>({id:c.id,label:c.label})),
        nextCursor:records.length>limit?token.encode(records[limit-1]!.id):null};
    });
  }

  list(auth:CountAuth,input:Record<string,unknown>) {
    const {branchId,locationId,state,...page}=closed(input,["branchId","locationId","state","limit","cursor"]);
    if(branchId!==undefined) countId(branchId,"branchId");
    if(locationId!==undefined) countId(locationId,"locationId");
    if(state!==undefined && !states.some(s=>s===state)) invalid("state");
    const {limit,cursor}=new PaginationPipe().transform(page);
    return this.scoped(auth,async ctx=>{
      const bindings=[];
      for(const p of this.locations(ctx)) {
        if(branchId!==undefined && p.branchId!==branchId || locationId!==undefined && p.locationId!==locationId) continue;
        const reviewer=await this.reviewer(ctx,p);
        if(ctx.owner || reviewer || Object.hasOwn(p.counters,ctx.member)) bindings.push({p,reviewer});
      }
      if(!bindings.length && (branchId!==undefined||locationId!==undefined)) throw new NotFoundException();
      const token=this.cursor(ctx,cursor,["list",branchId,locationId,state,bindings.map(({p,reviewer})=>[p.locationId,p.policyVersion,reviewer])]);
      const ids=bindings.map(b=>b.p.locationId), reviews=bindings.filter(b=>b.reviewer).map(b=>b.p.locationId);
      const memberLocations=bindings.filter(b=>Object.hasOwn(b.p.counters,ctx.member)).map(b=>b.p.locationId);
      const rows=(await ctx.tx.query<CountRow>(`SELECT * FROM stock_counts WHERE tenant_id=$1 AND location_id=ANY($2::uuid[])
        AND ($3::boolean OR (location_id=ANY($4::uuid[]) AND $5<>creator_user AND $5<>counter_user AND $5 IS DISTINCT FROM verifier_user)
          OR (location_id=ANY($6::uuid[]) AND ((counter_id=$7 AND counter_user=$5) OR (verifier_id=$7 AND verifier_user=$5))))
        AND ($8::text IS NULL OR state=$8)
        AND ($9::uuid IS NULL OR (updated_at,id)<(SELECT updated_at,id FROM stock_counts WHERE tenant_id=$1 AND id=$9))
        ORDER BY updated_at DESC,id DESC LIMIT $10`,[ctx.tenant,ids,ctx.owner,reviews,ctx.user,memberLocations,ctx.member,state??null,token.id??null,limit+1])).rows;
      const items=[];
      for (const row of rows.slice(0,limit)) {
        const {p}=bindings.find(b=>b.p.locationId===row.location_id)!;
        const view=await this.viewAs(ctx,p,row);
        items.push({...this.basic(p,row,view),...this.progress(await this.lines(ctx,row),view,row)});
      }
      return {items,nextCursor:rows.length>limit?token.encode(rows[limit-1]!.id):null};
    });
  }
}
