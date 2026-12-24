import { createHmac } from "node:crypto";
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { WorkspaceService } from "../workspaces/service.js";
import type { RoleAdministrationService } from "../role-administration/service.js";
import { invalid, PaginationPipe } from "../http/contract.js";
import { barcodeQuery, conflict } from "../catalog-products/model.js";
import type { InventoryService } from "./service.js";
import type { Ledger } from "./ledger.js";
import { balances } from "./queries.js";
import { decimal, scaled } from "./model.js";
import { clock } from "./reservation-model.js";
import { id, outstanding, stale, states, transitions } from "./transfer-model.js";
import type { Access,Action,Auth,Context,Header,Line,Route,TransferPolicy } from "./transfer-model.js";

const headers=`SELECT h.*,
 (SELECT count(*)::integer FROM transfer_lines WHERE tenant_id=h.tenant_id AND transfer_id=h.id) line_count,
 (SELECT occurred_at FROM transfer_commands WHERE tenant_id=h.tenant_id AND transfer_id=h.id AND action='DISPATCH') dispatched_at,
 (SELECT user_id FROM transfer_commands WHERE tenant_id=h.tenant_id AND transfer_id=h.id AND action='DISPATCH') dispatcher,
 (SELECT member_id FROM transfer_commands WHERE tenant_id=h.tenant_id AND transfer_id=h.id AND action='APPROVE') approver,
 EXISTS(SELECT FROM transfer_commands WHERE tenant_id=h.tenant_id AND transfer_id=h.id AND action IN ('EXCEPTION','RECEIVE') AND user_id=$2) reported,
 h.state IN ('IN_TRANSIT','EXCEPTION') AND EXISTS(SELECT FROM transfer_entries WHERE tenant_id=h.tenant_id AND transfer_id=h.id
 AND kind IN ('ACCEPTED','DAMAGED')) AND EXISTS(SELECT FROM transfer_lines l WHERE l.tenant_id=h.tenant_id AND l.transfer_id=h.id AND
 l.requested>coalesce((SELECT sum(quantity) FROM transfer_entries WHERE tenant_id=h.tenant_id AND line_id=l.id AND kind IN ('ACCEPTED','DAMAGED')),0)) partial
 FROM stock_transfers h WHERE h.tenant_id=$1`;

export class TransferRead {
  constructor(protected readonly ledger:Ledger,protected readonly policy:TransferPolicy,
    private readonly inventory:InventoryService,private readonly workspace:WorkspaceService,private readonly roles:RoleAdministrationService){}
  protected sign(...parts:unknown[]){
    return createHmac("sha256",this.ledger.policy.key).update(JSON.stringify(["transfer",...parts])).digest("hex");
  }
  protected scoped<T>(auth:Auth,work:(ctx:Context)=>Promise<T>){
    return this.inventory.transaction(auth,async tx=>{
      const {tenantId:tenant,membershipId:member,principal}=auth;
      if(!this.policy.enabled(tenant)) throw new NotFoundException();
      const authority=await this.workspace.lockAuthority(tx,principal);
      if(!member||!authority||authority.membershipId!==member||authority.tenantId!==tenant||authority.revision!==auth.revision)
        throw new ForbiddenException();
      const active=(await tx.query<{kind:string}>(`SELECT m.kind FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
        WHERE m.id=$1 AND m.tenant_id=$2 AND t.status='ACTIVE' AND m.status='ACTIVE' AND m.verified_at IS NOT NULL`,[member,tenant])).rows[0];
      if(!active||!["OWNER","MEMBER"].includes(active.kind)) throw new ForbiddenException();
      return work({tx,tenant,member,user:principal.id,auth,owner:active.kind==="OWNER",elevated:authority.grants.some(g=>g.resource==="workspace"&&g.action==="setup")});
    });
  }
  protected async access(ctx:Context,routeId?:string,write=false){
    const routes=this.policy.routes(ctx.tenant);
    if(new Set(routes.map(r=>r.id)).size!==routes.length) throw new ServiceUnavailableException();
    const branches=ctx.owner?[]:(await this.roles.branchAccess(ctx.tx,ctx.tenant,ctx.member)).branchIds;
    const result:Access[]=[];
    for(const route of routes){
      if(routeId&&route.id!==routeId) continue;
      const {source:s,destination:d}=route;
      if(s.branchId===d.branchId||!Number.isInteger(route.maxLines)||route.maxLines<1||route.maxLines>25||
        !Number.isSafeInteger(route.policyVersion)||route.policyVersion<1) throw new ServiceUnavailableException();
      const ends=[s,d].sort((a,b)=>a.branchId.localeCompare(b.branchId));
      const grants=route.grants[ctx.member]??[];
      if(!ctx.owner&&(!grants.length||ends.some(e=>!branches.includes(e.branchId)))) continue;
      let stock=true;
      for(const e of ends){
        await this.ledger.check(ctx.tx,ctx.tenant,e.branchId,e.locationId,write);
        if(!ctx.owner) try{
          await this.roles.authorizeOperation(ctx.tx,ctx.auth,{resource:"stock",action:"read",fields:["id","branchId","quantity","status","unitCode"],
            object:{tenantId:ctx.tenant,branchId:e.branchId}});
        } catch(error){if(error instanceof ForbiddenException) stock=false;else throw error;}
      }
      const actions:Action[]=ctx.owner?(ctx.elevated?["REQUEST","CANCEL"]:[]):grants.filter(a=>stock||!["REQUEST","APPROVE","RESOLVE"].includes(a));
      result.push({route,stock,actions});
    }
    if(!result.length) throw new NotFoundException();
    return result;
  }
  protected async load(ctx:Context,key:string,write=false){
    const h=(await ctx.tx.query<Header>(headers+" AND h.id=$3"+(write?" FOR UPDATE OF h":""),[ctx.tenant,ctx.user,key])).rows[0];
    if(!h) throw new NotFoundException();
    const a=(await this.access(ctx,h.route_id,write))[0]!;
    if(!this.bound(a.route,h)) throw new NotFoundException();
    const lines=(await ctx.tx.query<Line>(`SELECT l.*,r.* FROM transfer_lines l CROSS JOIN LATERAL (
      SELECT coalesce(sum(quantity) FILTER(WHERE kind='OUT'),0) dispatched,coalesce(sum(quantity) FILTER(WHERE kind='ACCEPTED'),0) accepted,
        coalesce(sum(quantity) FILTER(WHERE kind='DAMAGED'),0) damaged,coalesce(bool_or(kind='MISSING'),false) missing
        FROM transfer_entries WHERE tenant_id=l.tenant_id AND line_id=l.id) r
      WHERE l.tenant_id=$1 AND l.transfer_id=$2 ORDER BY l.variant_id`+(write?" FOR UPDATE OF l":""),[ctx.tenant,key])).rows;
    return {h,a,lines};
  }
  private bound(r:Route,h:Header){
    return r.source.branchId===h.source_branch_id&&r.source.locationId===h.source_location_id&&
      r.destination.branchId===h.destination_branch_id&&r.destination.locationId===h.destination_location_id;
  }
  protected async checker(ctx:Context,h:Header,lines:Line[],member:string){
    const totals=new Map<string,bigint>();
    for(const l of lines) totals.set(l.unit,(totals.get(l.unit)??0n)+scaled(l.requested));
    for(const [unitCode,q] of totals) for(const branch of [h.source_branch_id,h.destination_branch_id]){
      if(!await this.roles.stockChecker(ctx.tx,ctx.tenant,member,branch,{makerId:h.requester_user,unitCode,quantity:decimal(q)})) throw new ForbiddenException();
    }
  }
  protected async snapshots(ctx:Context,r:Route,ids:string[]){
    const items=await this.ledger.products.stockItems(ctx.tx,ctx.tenant,ids);
    if(items.length!==ids.length||items.some(i=>!i.active||!r.variants.includes(i.id))) throw new NotFoundException();
    await ctx.tx.query("SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=ANY($2::uuid[]) ORDER BY variant_id,location_id FOR UPDATE",[ctx.tenant,ids]);
    const at=await clock(ctx.tx);
    const rows=[];
    for(const item of items){
      const unit=this.ledger.unit(ctx.tenant,item);
      const all=await balances(ctx.tx,ctx.tenant,item,unit,at);
      const view=(e:Route["source"])=>{
        const {onHand,reserved,allocated,available,version,status}=all.at(e.branchId,e.locationId);
        return {onHand:all.valid?onHand:null,reserved,allocated,available,version,status,pickedAllocation:all.valid?decimal(all.picks.get(e.locationId)??0n):null};
      };
      rows.push({variantId:item.id,sku:item.sku,onePiece:item.onePiece,...unit,source:view(r.source),destination:view(r.destination)});
    }
    return {rows,at};
  }
  protected checkLines(action:Action,lines:Line[],rows:Awaited<ReturnType<TransferRead["snapshots"]>>["rows"]){
    for(const l of lines){
      const s=rows.find(row=>row.variantId===l.variant_id)!;
      if(s.unit!==l.unit||s.scale!==l.scale||s.onePiece!==l.one_piece||s.sku!==l.sku_snapshot||
        s.source.available===null||s.destination.available===null) conflict("STOCK_MISMATCH","Stock needs review.");
      if((action==="APPROVE"||action==="PICK")&&scaled(s.source.available)<scaled(l.requested))
        conflict("INSUFFICIENT_STOCK","Review the available stock before picking.");
    }
  }
  protected tag(ctx:Context,h:Header,rows:unknown){
    return '"'+this.sign(ctx.tenant,ctx.member,ctx.auth.revision,h.id,h.version,h.policy_version,rows)+'"';
  }
  protected allowed(ctx:Context,a:Access,h:Header,action:Action){
    if(!a.actions.includes(action)) return false;
    if(action==="CANCEL") return ctx.owner||ctx.user===h.requester_user||a.actions.includes("APPROVE");
    if(action==="APPROVE"||action==="RESOLVE") return ctx.user!==h.requester_user&&!h.reported;
    if(action==="RECEIVE"||action==="EXCEPTION") return ctx.user!==h.dispatcher;
    return true;
  }
  private summary(ctx:Context,a:Access,h:Header,count:number){
    return {id:h.id,routeId:h.route_id,sourceLabel:a.route.source.label,destinationLabel:a.route.destination.label,
      version:h.version,state:h.state,partial:h.partial,updatedAt:h.updated_at,dispatchedAt:h.dispatched_at,lineCount:count,
      allowedActions:this.policy.accepting(ctx.tenant)&&h.policy_version===a.route.policyVersion?
        transitions[h.state].filter(k=>this.allowed(ctx,a,h,k)):[]};
  }
  lookupBarcode(auth:Auth,key:string,query:Record<string,unknown>){
    const {leg,...label}=query;
    if(leg!=="PICK"&&leg!=="RECEIVE") return invalid("leg");
    const code=barcodeQuery(label);
    return this.scoped(auth,async ctx=>{
      const {h,a,lines}=await this.load(ctx,id(key));
      if(!this.allowed(ctx,a,h,leg)) throw new ForbiddenException();
      if(!this.policy.accepting(ctx.tenant)) throw new ServiceUnavailableException();
      if(h.policy_version!==a.route.policyVersion||!transitions[h.state].includes(leg)) return stale();
      if(leg==="PICK"){
        if(!h.approver||!a.route.grants[h.approver]?.includes("APPROVE")) throw new ForbiddenException();
        await this.checker(ctx,h,lines,h.approver);
      }
      const item=await this.ledger.products.resolveActiveBarcode(ctx.tx,ctx.tenant,code);
      const matches=lines.filter(l=>l.variant_id===item.variantId);
      const line=matches[0];
      if(!line||matches.length!==1||(leg==="RECEIVE"&&outstanding(line)<=0n)) throw new NotFoundException();
      // Check only this position. The command still revalidates the entire transfer and its ETag.
      const {rows}=await this.snapshots(ctx,a.route,[line.variant_id]);
      this.checkLines(leg,[line],rows);
      return {lineId:line.id,leg,version:h.version};
    });
  }
  detail(auth:Auth,key:string){
    return this.scoped(auth,async ctx=>{
      const {h,a,lines}=await this.load(ctx,id(key));
      const {rows,at}=await this.snapshots(ctx,a.route,lines.map(l=>l.variant_id));
      const summary=this.summary(ctx,a,h,lines.length);
      const open=lines.some(l=>outstanding(l)>0n);
      if(rows.some(row=>row.source.status==="MISMATCH"||row.destination.status==="MISMATCH")) summary.allowedActions=[];
      if(!ctx.owner&&ctx.user!==h.requester_user&&h.state!=="REQUESTED") summary.allowedActions=summary.allowedActions.filter(k=>k!=="CANCEL");
      summary.allowedActions=summary.allowedActions.filter(k=> k==="RESOLVE"?!open:k==="EXCEPTION"?lines.some(l=>!l.missing&&outstanding(l)>0n):k==="RECEIVE"?open:true);
      return {tag:this.tag(ctx,h,rows),body:{...summary,checkedAt:at,lines:lines.map((l,i)=>({
        lineId:l.id,variantId:l.variant_id,sku:l.sku_snapshot,unit:l.unit,scale:l.scale,requested:decimal(scaled(l.requested)),
        picked:h.state==="PICKED"?decimal(scaled(l.requested)):"0",dispatched:decimal(scaled(l.dispatched)),
        accepted:decimal(scaled(l.accepted)),damaged:decimal(scaled(l.damaged)),missing:l.missing,outstanding:decimal(outstanding(l)),
        ...(a.stock?{source:rows[i]!.source,destination:rows[i]!.destination}:{})}))}};
    });
  }
  read(auth:Auth,q:Record<string,unknown>,mode:"options"|"list"|"history",key?:string){
    return this.scoped(auth,async ctx=>{
      const {routeId,state,...rest}=q;
      if(routeId!==undefined&&mode==="history"||state!==undefined&&(mode!=="list"||!states.some(s=>s===state))) invalid("query");
      const {limit,cursor}=new PaginationPipe().transform(rest);
      const access=key?[(await this.load(ctx,id(key))).a]:await this.access(ctx,routeId===undefined?undefined:id(routeId));
      const binding=[ctx.tenant,ctx.member,auth.revision,mode,key,routeId,state,access.map(a=>[a.route.id,a.route.policyVersion])];
      const encode=(v:string)=>Buffer.from(v+"."+this.sign(binding,v)).toString("base64url");
      const after=cursor?Buffer.from(cursor,"base64url").toString().split(".")[0]:null;
      if(cursor&&(!after||encode(after)!==cursor)) invalid("cursor");
      const checkedAt=await clock(ctx.tx);
      const page=(items:unknown[],next?:string)=>({items,checkedAt,nextCursor:next?encode(next):null});
      if(mode==="options"){
        const routes=access.map(({route:r,actions})=>({id:r.id,sourceLabel:r.source.label,destinationLabel:r.destination.label,
          maxLines:r.maxLines,policyVersion:r.policyVersion,allowedActions:this.policy.accepting(ctx.tenant)?actions:[]}));
        const a=access[0]!;
        if(!routeId) return {...page([]),routes};
        if(!a.actions.includes("REQUEST")) throw new ForbiddenException();
        const ids=a.route.variants.filter(v=>!after||v>after).sort();
        const {rows}=await this.snapshots(ctx,a.route,ids.slice(0,limit));
        return {...page(rows.map(({variantId,sku,unit,scale,source})=>({variantId,sku,unit,scale,source})),ids.length>limit?ids[limit-1]:undefined),routes};
      }
      if(key){
        const {rows}=await ctx.tx.query<{action:string;version:number;occurredAt:Date;reason:string;deliveryRef:string|null;entries:unknown[]}>(`
          SELECT action,resulting_version AS version,occurred_at AS "occurredAt",reason,delivery_ref AS "deliveryRef",
          coalesce((SELECT jsonb_agg(jsonb_build_object('lineId',line_id,'kind',kind,'quantity',trim_scale(quantity)::text,
            'reference',CASE WHEN $5 AND movement_id IS NOT NULL THEN 'TRF/'||upper(e.id::text) END,
            'branchId',CASE WHEN $5 THEN branch_id END,'locationId',CASE WHEN $5 THEN location_id END,'variantId',variant_id))
            FROM transfer_entries e WHERE e.tenant_id=c.tenant_id AND e.command_id=c.id),'[]') entries
          FROM transfer_commands c WHERE tenant_id=$1 AND transfer_id=$2 AND ($3::int IS NULL OR resulting_version<$3)
          ORDER BY resulting_version DESC LIMIT $4`,[ctx.tenant,key,after,limit+1,ctx.owner]);
        return page(rows.slice(0,limit),rows.length>limit?String(rows[limit-1]!.version):undefined);
      }
      const rows=(await ctx.tx.query<Header>(headers+` AND route_id=ANY($3::uuid[]) AND ($4::text IS NULL OR state=$4)
        AND ($5::uuid IS NULL OR (updated_at,id)<(SELECT updated_at,id FROM stock_transfers WHERE tenant_id=$1 AND id=$5))
        ORDER BY updated_at DESC,id DESC LIMIT $6`,[ctx.tenant,ctx.user,access.map(a=>a.route.id),state??null,after,limit+1])).rows;
      const result=[];
      for(const h of rows.slice(0,limit)){
        const a=access.find(a=>a.route.id===h.route_id)!;
        if(!this.bound(a.route,h)) conflict("STOCK_MISMATCH","Route needs review.");
        result.push(this.summary(ctx,a,h,h.line_count));
      }
      return page(result,rows.length>limit?rows[limit-1]!.id:undefined);
    });
  }
}
