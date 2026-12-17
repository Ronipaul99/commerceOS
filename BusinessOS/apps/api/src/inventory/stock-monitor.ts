import { randomUUID } from "node:crypto";
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import type { Sql } from "../owner-auth/types.js";
import { mac,uuid } from "../owner-auth/crypto.js";
import type { WorkspaceService } from "../workspaces/service.js";
import type { RoleAdministrationService } from "../role-administration/service.js";
import { identifier } from "../catalog-products/model.js";
import { invalid,PaginationPipe,requireMatchingFingerprint } from "../http/contract.js";
import type { Ledger } from "./ledger.js";
import type { InventoryService } from "./service.js";
import type { MonitorLocation,MonitorPolicy } from "./monitor-policy.js";
import { classify,observe,quarantine } from "./monitor-observation.js";
import type { Monitor } from "./monitor-observation.js";
import { decimal,scaled } from "./model.js";
import { balances } from "./queries.js";
import { closed,clock } from "./reservation-model.js";

type Auth=RequestContext["auth"];
type Access=MonitorLocation&{canEdit:boolean;canInvestigate:boolean};
type Scope={tx:Sql;tenant:string;member:string;user:string;locations:Access[]};
const id=(value:unknown,field:string)=>identifier(value,field,true);
function position(locations:Access[],data:Record<string,unknown>){
  const branchId=id(data.branchId,"branchId"),locationId=id(data.locationId,"locationId");
  const p=locations.find(l=>l.branchId===branchId&&l.locationId===locationId);
  if(!p)throw new NotFoundException();
  return p;
}
export class StockMonitor {
  constructor(private readonly ledger:Ledger,private readonly policy:MonitorPolicy,private readonly inventory:InventoryService,
    private readonly workspace:WorkspaceService,private readonly roles:RoleAdministrationService){}
  private scoped<T>(auth:Auth,work:(scope:Scope)=>Promise<T>){
    return this.inventory.transaction(auth,async tx=>{
      const {tenantId:tenant,membershipId:member,principal}=auth;
      if(!this.policy.tenants().includes(tenant))throw new NotFoundException();
      const current=await this.workspace.lockAuthority(tx,principal);
      if(!member||!current||current.tenantId!==tenant||current.membershipId!==member||current.revision!==auth.revision)
        throw new ForbiddenException();
      const active=(await tx.query<{kind:string}>(`SELECT m.kind FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
        WHERE m.id=$1 AND m.tenant_id=$2 AND m.status='ACTIVE' AND t.status='ACTIVE' AND m.verified_at IS NOT NULL`,[member,tenant])).rows[0];
      if(!active||!["OWNER","MEMBER"].includes(active.kind))throw new ForbiddenException();
      const owner=active.kind==="OWNER",elevated=owner&&current.grants.some(g=>g.resource==="workspace"&&g.action==="setup");
      const locations:Access[]=[];
      for(const l of this.policy.locations(tenant)){
        if(!owner){
          if(!l.investigators.includes(member))continue;
          try{
            await this.roles.authorizeOperation(tx,auth,{resource:"stock",action:"read",fields:["id","branchId","quantity","status","unitCode"],
              object:{tenantId:tenant,branchId:l.branchId}});
          }catch(error){if(error instanceof ForbiddenException)continue;throw error;}
        }
        const ref=await this.ledger.branches.onboardingReferences(tx,tenant,l.branchId,[l.locationId]);
        if(ref.locations[0]?.active&&ref.locations[0].branch_id===l.branchId)
          locations.push({...l,canEdit:elevated,canInvestigate:!owner||elevated});
      }
      if(!locations.length)throw new NotFoundException();
      return work({tx,tenant,member,user:principal.id,locations});
    });
  }
  locations(auth:Auth){
    return this.scoped(auth,async({tx,tenant,locations})=>{
      const status=(await tx.query<{completed_at:Date|null;exhausted_at:Date|null}>(
        "SELECT completed_at,exhausted_at FROM stock_sweeps WHERE tenant_id=$1",[tenant])).rows[0];
      return {items:locations.map(({branchId,locationId,label,canEdit,canInvestigate})=>({branchId,locationId,label,canEdit,canInvestigate})),
        accepting:this.policy.accepting(tenant),completedAt:status?.completed_at??null,exhausted:!!status?.exhausted_at};
    });
  }
  list(auth:Auth,input:Record<string,unknown>){
    return this.scoped(auth,async({tx,tenant,member,locations})=>{
      const {branchId,locationId}=position(locations,input);
      const {view,branchId:branch,locationId:location,...paging}=input;
      if(view!=="LOW"&&view!=="DRIFT"&&view!=="SETTINGS")invalid("view");
      const {limit,cursor}=new PaginationPipe().transform(paging);
      if(limit>25)invalid("limit");
      const encode=(after:string)=>Buffer.from(after+"."+mac(this.ledger.policy.key,"monitor-page",tenant,member,
        auth.revision,JSON.stringify([branch,location,view,after])).toString("hex")).toString("base64url");
      const after=cursor?Buffer.from(cursor,"base64url").toString().split(".")[0]:null;
      if(cursor&&(!after||encode(after)!==cursor))invalid("cursor");
      await this.ledger.check(tx,tenant,branchId,locationId,false);
      const rows=(await tx.query<{variant_id:string}>(view==="SETTINGS"?
        `SELECT v.id AS variant_id FROM catalog_variants v JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
         WHERE v.tenant_id=$1 AND v.status='ACTIVE' AND p.status='ACTIVE' AND ($2::uuid IS NULL OR v.id>$2) ORDER BY v.id LIMIT $3`:
        `SELECT variant_id FROM stock_monitors m WHERE tenant_id=$1 AND branch_id=$4 AND location_id=$5
         AND state=ANY($6::text[]) AND ($2::uuid IS NULL OR variant_id>$2)
         AND (state<>'LOW' OR NOT EXISTS (
           SELECT 1 FROM stock_monitors h WHERE h.tenant_id=m.tenant_id AND h.variant_id=m.variant_id
             AND h.state IN ('OPEN','INVESTIGATING')))
         ORDER BY variant_id LIMIT $3`,
      [tenant,after,limit+1,...(view==="SETTINGS"?[]:[branchId,locationId,view==="LOW"?["LOW"]:["OPEN","INVESTIGATING"]])])).rows;
      const ids=rows.slice(0,limit).map(r=>r.variant_id);
      const variants=await this.ledger.products.stockItems(tx,tenant,ids);
      const records=(await tx.query<Monitor&{variant_id:string}>(`SELECT * FROM stock_monitors
        WHERE tenant_id=$1 AND location_id=$2 AND variant_id=ANY($3::uuid[])`,[tenant,locationId,ids])).rows;
      const checkedAt=await clock(tx),items=[];
      for(const item of variants){
        const m=records.find(r=>r.variant_id===item.id);
        if(!this.ledger.policy.unitFor(tenant,item.id)&&!m)continue;
        const unit=m?{unit:m.unit,scale:m.scale}:this.ledger.unit(tenant,item);
        const point=m?.threshold==null?null:decimal(scaled(m.threshold));
        const live=view==="SETTINGS";
        if(!live&&!m)continue;
        const replay=live?await balances(tx,tenant,item,unit,checkedAt):null;
        const snapshot=replay?replay.inspect(branchId,locationId):m!.snapshot;
        // A different position may still be held even after the journal matches again.
        if(replay&&!replay.valid&&!quarantine(m?.state)){
          snapshot.available=null;
          snapshot.reason??="SKU_REVIEW";
        }
        if(quarantine(m?.state)){snapshot.available=null;snapshot.reason??="RECHECK_REQUIRED";}
        const state=quarantine(m?.state)?m!.state:classify(snapshot.available,point);
        items.push({variantId:item.id,sku:item.sku,...unit,threshold:point,version:m?.version??0,state,...snapshot,
          checkedAt:live?checkedAt:m!.checked_at});
      }
      return {items,checkedAt,nextCursor:rows.length>limit?encode(ids.at(-1)!):null};
    });
  }
  write(auth:Auth,input:unknown,investigate:boolean,key:string,request:string){
    const data=closed(input,["branchId","locationId","variantId","expectedVersion",investigate?"action":"threshold"]);
    const variantId=id(data.variantId,"variantId"),expected=data.expectedVersion;
    if(typeof expected!=="number"||!Number.isSafeInteger(expected)||expected<0)invalid("expectedVersion");
    const action=investigate?data.action:data.threshold===null?"CLEAR":"SET";
    if(action!=="ACKNOWLEDGE"&&action!=="RECHECK"&&investigate)invalid("action");
    if(action!=="ACKNOWLEDGE"&&action!=="RECHECK"&&action!=="SET"&&action!=="CLEAR")invalid("action");
    return this.scoped(auth,async({tx,tenant,member,user,locations})=>{
      const {branchId,locationId,canEdit,canInvestigate}=position(locations,data);
      if(investigate?!canInvestigate:!canEdit)throw new ForbiddenException();
      await this.ledger.check(tx,tenant,branchId,locationId,true);
      const digest=mac(this.ledger.policy.key,"monitor-key",tenant,key).toString("hex");
      const fingerprint=mac(this.ledger.policy.key,"monitor-input",tenant,member,user,
        JSON.stringify([branchId,locationId,variantId,expected,action,data.threshold])).toString("hex");
      const prior=(await tx.query<{receipt:object;fingerprint:string}>(
        "SELECT receipt,fingerprint FROM stock_monitor_facts WHERE tenant_id=$1 AND key_digest=$2",[tenant,digest])).rows[0];
      if(prior){requireMatchingFingerprint(prior.fingerprint,fingerprint);return prior.receipt;}
      if(!this.policy.accepting(tenant))throw new ServiceUnavailableException();
      const [item]=await this.ledger.products.stockItems(tx,tenant,[variantId]);
      if(!item)throw new NotFoundException();
      await tx.query("SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=$2 ORDER BY location_id FOR UPDATE",[tenant,variantId]);
      return observe(this.ledger,tx,tenant,{branchId,locationId,variantId},item,await clock(tx),
        {action,expected,threshold:data.threshold,digest,fingerprint,member,user,request:uuid.test(request)?request:randomUUID()});
    });
  }
}
