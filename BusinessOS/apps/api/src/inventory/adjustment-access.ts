import { ForbiddenException,NotFoundException,ServiceUnavailableException } from "@nestjs/common";
import type { WorkspaceService } from "../workspaces/service.js";
import type { RoleAdministrationService } from "../role-administration/service.js";
import type { InventoryService } from "./service.js";
import type { Ledger } from "./ledger.js";
import type { Position } from "./position.js";
import { same } from "./reservation-model.js";
import { balances } from "./queries.js";
import { decimal,scaled } from "./model.js";
import { grants,kinds,threshold } from "./adjustment-model.js";
import type { Auth,Binding,AdjustmentFixture,Session,Row } from "./adjustment-model.js";

export class AdjustmentAccess {
  constructor(protected readonly ledger:Ledger, protected readonly policy:AdjustmentFixture,
    private readonly inventory:InventoryService,private readonly workspace:WorkspaceService,
    protected readonly roles:RoleAdministrationService){}

  protected scoped<T>(auth:Auth,work:(ctx:Session)=>Promise<T>){
    return this.inventory.transaction(auth,async tx=>{
      const {tenantId:tenant,membershipId,principal}=auth;
      if(!this.policy.enabled(tenant)) throw new NotFoundException();
      const live=await this.workspace.lockAuthority(tx,principal);
      if(!membershipId || !live || live.tenantId!==tenant || live.membershipId!==membershipId || live.revision!==auth.revision)
        throw new ForbiddenException();
      const m=(await tx.query<{kind:string}>(`SELECT m.kind FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
        WHERE t.status='ACTIVE' AND m.tenant_id=$1 AND m.id=$2 AND m.verified_at IS NOT NULL`,[tenant,membershipId])).rows[0];
      if(!m || !["MEMBER","OWNER"].includes(m.kind)) throw new ForbiddenException();
      const actor={auth,tenantId:tenant,membershipId,userId:principal.id,owner:m.kind==="OWNER",
        elevated:live.grants.some(g=>g.resource==="workspace" && g.action==="setup")};
      return work({tx,actor,tenant});
    });
  }

  protected async bindings({tx,actor,tenant}:Session,ownerOnly=false){
    if(ownerOnly && !actor.owner) throw new ForbiddenException();
    const all=this.policy.positions(tenant);
    if(new Set(all.map(p=>p.variantId+p.locationId)).size!==all.length) throw new ServiceUnavailableException();
    const visible:Binding[]=[];
    for(const p of all){
      const rights=grants(p,actor.membershipId);
      if(actor.owner){if(rights.includes("make")) visible.push(p);continue;}
      if(!rights.includes("details")) continue;
      try{
        await this.roles.authorizeOperation(tx,actor.auth,{resource:"stock",action:"read",
          fields:["id","branchId","quantity","status","unitCode"],object:{tenantId:tenant,branchId:p.branchId}});
        visible.push(p);
      }catch(e){if(!(e instanceof ForbiddenException))throw e;}
    }
    if(!visible.length && !actor.owner) throw new ForbiddenException();
    return visible;
  }

  protected async binding(ctx:Session,position:Position,ownerOnly=false){
    const p=(await this.bindings(ctx,ownerOnly)).find(b=>same(position,b));
    if(!p) throw new NotFoundException();
    return p;
  }

  protected async lock({tx,tenant}:Session,p:Binding){
    await this.ledger.check(tx,tenant,p.branchId,p.locationId,true);
    const [item]=await this.ledger.products.stockItems(tx,tenant,[p.variantId]);
    if(!item?.active) throw new NotFoundException();
    await tx.query("SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=$2 ORDER BY location_id FOR UPDATE",[tenant,p.variantId]);
    if(!Number.isSafeInteger(p.version)||p.version<1) throw new ServiceUnavailableException();
    const config=this.ledger.unit(tenant,item);
    return {item,config};
  }

  protected async position(ctx:Session,p:Binding,locked:Awaited<ReturnType<AdjustmentAccess["lock"]>>,at:Date){
    const {tx,tenant,actor}=ctx;
    const {item,config}=locked;
    const limit=threshold(p,config.scale);
    const stock=await balances(tx,tenant,item,config,at);
    const current=stock.at(p.branchId,p.locationId);
    const controls=stock.controls.get(p.locationId);
    const damage=scaled(controls?.damage??"0");
    const {branchId,locationId,variantId,branchLabel,locationLabel}=p;
    const position={branchId,locationId,variantId,branchLabel,locationLabel,sku:item.sku,...config,
      onHand:stock.valid?current.onHand:null,reserved:current.reserved,
      allocated:current.allocated===null?null:decimal(scaled(current.allocated)-damage),
      pendingDamage:stock.valid?decimal(damage):null,quarantined:stock.valid?decimal(scaled(controls?.quarantine??"0")):null,
      available:current.available,stockVersion:current.version,quarantineVersion:stock.valid?controls?.sequence??0:null,
      policyVersion:p.version,status:current.status,allowedKinds:stock.valid && actor.elevated && this.policy.accepting(tenant)?kinds:[],
      writeOffReviewFrom:grants(p,actor.membershipId).includes("smallWrite")?decimal(limit):null};
    return {position,total:stock.total};
  }

  protected async record(ctx:Session,id:string,lock=false){
    const {tx,tenant}=ctx;
    const row=(await tx.query<Row>(`SELECT a.*,c.decision_reason FROM adjustments a LEFT JOIN adjustment_commands c
      ON c.tenant_id=a.tenant_id AND c.adjustment_id=a.id AND c.resulting_version=2
      WHERE a.tenant_id=$1 AND a.id=$2`+(lock?" FOR UPDATE OF a":""),[tenant,id])).rows[0];
    if(!row) throw new NotFoundException();
    return row;
  }

  protected async inspect(ctx:Session,p:Binding,row:Row){
    const {tx,actor,tenant}=ctx;
    const rights=grants(p,actor.membershipId);
    const max=actor.owner?undefined:await this.roles.stockChecker(tx,tenant,actor.membershipId,p.branchId,{
      makerId:row.maker_user_id,quantity:decimal(scaled(row.quantity)),unitCode:row.unit});
    const maker=(await tx.query(`SELECT 1 FROM tenant_memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1
      AND m.id=$2 AND m.kind='OWNER' AND m.status='ACTIVE' AND u.status='ACTIVE'`,[tenant,row.maker_membership_id])).rows.length>0
      && grants(p,row.maker_membership_id).includes("make");
    return {max,approve:!!max && rights.includes("approve") && maker,
      reject:!!max && rights.includes("reject") && (row.kind!=="QUARANTINE" || rights.includes("clear")),
      cancel:actor.owner && actor.elevated && actor.userId===row.maker_user_id && row.kind!=="QUARANTINE"};
  }
}
