import { createHmac, timingSafeEqual } from "node:crypto";
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { WorkspaceService } from "../workspaces/service.js";
import type { RoleAdministrationService } from "../role-administration/service.js";
import { invalid } from "../http/contract.js";
import type { InventoryService } from "./service.js";
import type { Ledger } from "./ledger.js";
import type { CountPolicy, CountLocation } from "./count-policy.js";
import type { CountAuth, CountContext, CountViewer, CountLine, CountRow } from "./count-model.js";
import { countMismatch } from "./count-model.js";
import { balances } from "./queries.js";
import { decimal, scaled } from "./model.js";

export class CountAccess {
  constructor(protected readonly ledger: Ledger, protected readonly policy: CountPolicy,
    private readonly inventory: InventoryService, private readonly workspace: WorkspaceService,
    protected readonly roles: RoleAdministrationService) {}

  protected scoped<T>(auth: CountAuth, body: (ctx:CountContext)=>Promise<T>) {
    return this.inventory.transaction(auth,async tx=>{
      const {tenantId:tenant,membershipId:member,principal}=auth;
      if(!this.policy.enabled(tenant)) throw new NotFoundException();
      const authority=await this.workspace.lockAuthority(tx,principal);
      if(!member || !authority || authority.tenantId!==tenant || authority.membershipId!==member || authority.revision!==auth.revision)
        throw new ForbiddenException();
      const m=(await tx.query<{kind:string}>(`SELECT m.kind FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
        WHERE t.status='ACTIVE' AND m.tenant_id=$1 AND m.id=$2 AND m.verified_at IS NOT NULL`,[tenant,member])).rows[0];
      if(!m || !["OWNER","MEMBER"].includes(m.kind)) throw new ForbiddenException();
      return body({tx,auth,tenant,member,user:principal.id,owner:m.kind==="OWNER",
        elevated:authority.grants.some(g=>g.resource==="workspace" && g.action==="setup")});
    });
  }

  protected locations(ctx: CountContext) {
    const locations=this.policy.locations(ctx.tenant);
    if(new Set(locations.map(p=>p.locationId)).size!==locations.length) throw new ServiceUnavailableException();
    return locations;
  }

  protected binding(ctx: CountContext, branchId: string, locationId: string) {
    const p=this.locations(ctx).find(l=>l.branchId===branchId && l.locationId===locationId);
    if(!p) throw new NotFoundException();
    if(!Number.isSafeInteger(p.policyVersion)||p.policyVersion<1||!Number.isSafeInteger(p.maxLines)||p.maxLines<1||p.maxLines>100)
      throw new ServiceUnavailableException();
    return p;
  }

  protected async activeCounters(ctx:CountContext,p:CountLocation) {
    const {rows}=await ctx.tx.query<{id:string;user_id:string}>(`SELECT m.id,m.user_id FROM tenant_memberships m JOIN users u ON u.id=m.user_id
      WHERE m.tenant_id=$1 AND m.id=ANY($2::uuid[]) AND m.kind='MEMBER' AND m.verified_at IS NOT NULL
      AND m.status='ACTIVE' AND u.status='ACTIVE' ORDER BY m.id FOR SHARE OF m`,[ctx.tenant,Object.keys(p.counters)]);
    return rows.map(m=>({id:m.id,user:m.user_id,label:p.counters[m.id]!}));
  }

  protected async reviewer(ctx:CountContext,p:CountLocation) {
    if(ctx.owner || !p.reviewers.includes(ctx.member)) return false;
    try {
      await this.roles.authorizeOperation(ctx.tx,ctx.auth,{resource:"stock",action:"read",
        fields:["id","branchId","quantity","status","unitCode"],object:{tenantId:ctx.tenant,branchId:p.branchId}});
      return true;
    } catch(error) {
      if(error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  protected async viewAs(ctx:CountContext,p:CountLocation,row:CountRow):Promise<CountViewer> {
    if(ctx.owner) return "OWNER";
    if(Object.hasOwn(p.counters,ctx.member)) {
      if(row.counter_id===ctx.member && row.counter_user===ctx.user) return "COUNTER";
      if(row.verifier_id===ctx.member && row.verifier_user===ctx.user) return "VERIFIER";
    }
    if(ctx.user!==row.creator_user && ctx.user!==row.counter_user && ctx.user!==row.verifier_user && await this.reviewer(ctx,p)) return "SUPERVISOR";
    throw new NotFoundException();
  }

  protected async record(ctx:CountContext,id:string, lock=false) {
    const row=(await ctx.tx.query<CountRow>("SELECT * FROM stock_counts WHERE tenant_id=$1 AND id=$2"+(lock?" FOR UPDATE":""),[ctx.tenant,id])).rows[0];
    if(!row) throw new NotFoundException();
    return row;
  }

  protected async lines(ctx:CountContext,row:CountRow,round=row.round) {
    return (await ctx.tx.query<CountLine>(`SELECT * FROM stock_count_lines
      WHERE tenant_id=$1 AND count_id=$2 AND round=$3 ORDER BY variant_id`,[ctx.tenant,row.id,round])).rows;
  }

  protected async roster(ctx:CountContext,p:CountLocation, after?:string, limit?:number, only?:string[]) {
    const result=await ctx.tx.query<{id:string;sku:string}>(`WITH known AS (
      SELECT variant_id AS id FROM stock_balances WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3
      UNION SELECT variant_id FROM quarantine_lots WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3
      UNION SELECT unnest($4::uuid[])
    )
    SELECT v.id,v.normalized_sku AS sku FROM known k
      JOIN catalog_variants v ON v.tenant_id=$1 AND v.id=k.id
      JOIN catalog_products pr ON pr.tenant_id=v.tenant_id AND pr.id=v.product_id
      WHERE v.status='ACTIVE' AND pr.status='ACTIVE' AND ($5::uuid IS NULL OR v.id>$5)
      AND ($7::uuid[] IS NULL OR v.id=ANY($7)) ORDER BY v.id LIMIT $6`,[ctx.tenant,p.branchId,p.locationId,p.zeroStockVariantIds,after,limit,only]);
    return result.rows;
  }

  protected async current(ctx:CountContext,p:CountLocation,ids:string[],at:Date) {
    const items=await this.ledger.products.stockItems(ctx.tx,ctx.tenant,ids);
    if(items.length!==ids.length || items.some(item=>!item.active)) return countMismatch();
    await ctx.tx.query(`SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=ANY($2::uuid[])
      ORDER BY variant_id,location_id FOR UPDATE`,[ctx.tenant,ids]);
    const views=[];
    for(const item of items) {
      const unit=this.ledger.unit(ctx.tenant,item);
      const stock=await balances(ctx.tx,ctx.tenant,item,unit,at);
      const s=stock.at(p.branchId,p.locationId);
      if(!stock.valid || s.onHand===null || s.version===null || s.available===null ||
        s.reserved===null || s.allocated===null) return countMismatch();
      const control=stock.controls.get(p.locationId);
      const damage=scaled(control?.damage??"0");
      views.push({id:item.id,sku:item.sku,onePiece:item.onePiece,...unit,onHand:s.onHand,stockVersion:s.version,
        held:s.reserved,allocated:decimal(scaled(s.allocated)-damage),available:s.available,
        damage:decimal(damage),quarantineVersion:control?.sequence??0,total:stock.total});
    }
    return views;
  }

  protected signed(label:string,...values:unknown[]) {
    return createHmac("sha256",this.ledger.policy.key).update(JSON.stringify([label,...values])).digest("hex");
  }

  protected cursor(ctx:CountContext, token:string|undefined, scope:unknown) {
    const encode=(id:string)=>Buffer.from(id+"."+this.signed("count-page",ctx.tenant,ctx.member,ctx.auth.revision,scope,id)).toString("base64url");
    const id=token?Buffer.from(token,"base64url").toString().split(".")[0]:undefined;
    if(token && id) countIdentifier(token,id,encode);
    else if(token) invalid("cursor");
    return {encode,id};
  }
}

function countIdentifier(token:string,id:string,encode:(id:string)=>string) {
  const a=Buffer.from(token),b=Buffer.from(encode(id));
  if(a.length!==b.length || !timingSafeEqual(a,b)) invalid("cursor");
}
