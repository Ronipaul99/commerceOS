import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import type { RoleAdministrationService } from "../role-administration/service.js";
import type { WorkspaceService } from "../workspaces/service.js";
import type { Sql } from "../owner-auth/types.js";
import { equal, mac } from "../owner-auth/crypto.js";
import { identifier } from "../catalog-products/model.js";
import { invalid, PaginationPipe } from "../http/contract.js";
import type { InventoryService } from "./service.js";
import type { Ledger } from "./ledger.js";
import type { Actor, Line, Row, ReservationFixture } from "./reservation-model.js";
import { clock, closed, fields, same, view } from "./reservation-model.js";
import { snapshot } from "./reservation-journal.js";

export type Auth = RequestContext["auth"];
export class ReservationAccess {
  constructor(protected readonly ledger: Ledger, protected readonly policy: ReservationFixture,
    private readonly inventory: InventoryService, private readonly workspace: WorkspaceService,
    private readonly roles?: RoleAdministrationService,
    private readonly sessionSource?: (tx:Sql,tenant:string,row:Row)=>Promise<boolean>) {}

  protected scoped<T>(auth: Auth, write: boolean, work: (tx: Sql, actor: Actor)=>Promise<T>) {
    return this.inventory.transaction(auth,async tx=>{
      const {tenantId,membershipId,principal} = auth;
      if (!this.policy.enabled(tenantId)) throw new NotFoundException();
      const current = await this.workspace.lockAuthority(tx,principal);
      if (!current || !membershipId || current.tenantId!==tenantId || current.membershipId!==membershipId
        || current.revision!==auth.revision) throw new ForbiddenException();
      const member = (await tx.query<{kind:string}>(`SELECT kind FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id
        WHERE m.tenant_id=$1 AND m.id=$2 AND m.verified_at IS NOT NULL AND t.status='ACTIVE'`,[tenantId,membershipId])).rows[0];
      if (!member || !["OWNER","MEMBER"].includes(member.kind)) throw new ForbiddenException();
      const owner = member.kind==="OWNER";
      const elevated = current.grants.some(g=>g.resource==="workspace" && g.action==="setup");
      if (write && owner && !elevated) throw new ForbiddenException();
      const branches = owner ? [] : (await this.roles?.branchAccess(tx,tenantId,membershipId))?.branchIds ?? [];
      if (!owner && !branches.length) throw new ForbiddenException();
      return work(tx,{tenantId,membershipId,userId:principal.id,owner,elevated,branches});
    });
  }

  protected duration(tenant: string) {
    const policy = this.policy.policy(tenant);
    if (!policy || [policy.version,policy.ttlSeconds].some(n=>!Number.isSafeInteger(n)||n<1||n>2147483647))
      throw new ServiceUnavailableException();
    return policy;
  }

  protected lines(tenant: string, actor?: Actor) {
    const lines = this.policy.lines(tenant);
    if (new Set(lines.map(line=>line.sourceId)).size!==lines.length) throw new ServiceUnavailableException();
    if (!actor || actor.owner) return lines;
    return lines.filter(l=>actor.branches.includes(l.branchId) && l.grants[actor.membershipId]?.includes("read"));
  }

  protected line(tenant: string, sourceId: string, actor?: Actor, action?: "release"|"hold") {
    const line = this.lines(tenant,actor).find(l=>l.sourceId===sourceId);
    if (!line) throw new NotFoundException();
    if (action && actor && !actor.owner && !line.grants[actor.membershipId]?.includes(action)) throw new ForbiddenException();
    return line;
  }

  protected async existingLine(tx:Sql,tenant:string,row:Row,actor?:Actor,action?:"release",trustedSource=false) {
    if (this.sessionSource && (actor?.owner || trustedSource) && await this.sessionSource(tx,tenant,row)) {
      const line=this.lines(tenant,actor).find(l=>same(l,row));
      if (!line) throw new NotFoundException();
      return {...line,sourceId:row.sourceId};
    }
    return this.line(tenant,row.sourceId,actor,action);
  }

  protected async position(tx: Sql, tenant: string, line: Line, write: boolean) {
    await this.ledger.check(tx,tenant,line.branchId,line.locationId,true);
    const [item] = await this.ledger.products.stockItems(tx,tenant,[line.variantId]);
    if (!item?.active) throw new NotFoundException();
    if (write) await tx.query("SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=$2 AND location_id=$3 FOR UPDATE",
      [tenant,line.variantId,line.locationId]);
    return item;
  }

  protected async find(tx: Sql, tenant: string, id: string, actor?: Actor, lock=false) {
    const row = (await tx.query<Row>("SELECT "+fields+` FROM reservations WHERE tenant_id=$1 AND id=$2
      AND source_type='SOCIAL' AND ($3::uuid IS NULL OR maker_membership_id=$3)`+(lock?" FOR UPDATE":""),
    [tenant,id,actor && !actor.owner ? actor.membershipId : null])).rows[0];
    if (!row) throw new NotFoundException();
    return row;
  }

  get(auth: Auth, id: string) {
    return this.scoped(auth,false,async (tx,actor)=>{
      const row = await this.find(tx,actor.tenantId,identifier(id,"id",true),actor);
      const line = await this.existingLine(tx,actor.tenantId,row,actor);
      if (!same(row,line)) throw new NotFoundException();
      await this.ledger.check(tx,actor.tenantId,row.branchId,row.locationId,false);
      return view(row,await clock(tx));
    });
  }

  list(auth: Auth, input: Record<string,unknown>, history: boolean) {
    const {sourceId,branchId,locationId,state,...page} = closed(input,["sourceId","limit","cursor",
      ...(history ? ["branchId","locationId","state"] : [])]);
    const {limit,cursor} = new PaginationPipe().transform(page);
    const source = sourceId===undefined ? undefined : identifier(sourceId,"sourceId",true);
    if (state!==undefined && (typeof state!=="string" || !["ACTIVE","RELEASED","EXPIRED","CONSUMED"].includes(state))) invalid("state");
    if (source && (branchId!==undefined || locationId!==undefined)) invalid("sourceId");
    return this.scoped(auth,false,async(tx,actor)=>{
      const tenant = actor.tenantId;
      const binding = JSON.stringify([tenant,actor.membershipId,source,branchId,locationId,state,history]);
      const sign = (id: string)=>mac(this.ledger.policy.key,"reservation-page",binding,id).toString("base64url");
      const encode = (id: string)=>Buffer.from(id+"."+sign(id)).toString("base64url");
      const [after,proof] = Buffer.from(cursor ?? "","base64url").toString().split(".");
      if (cursor && (!after || !proof || !equal(Buffer.from(sign(after)),Buffer.from(proof)) || encode(after)!==cursor)) invalid("cursor");
      const selected = source ? this.line(tenant,source,actor) : undefined;
      const at = await clock(tx), checkedAt = at.toISOString();
      if (!history) {
        const lines = (selected ? [selected] : this.lines(tenant,actor)).filter(l=>!after || l.sourceId>after)
          .sort((a,b)=>a.sourceId<b.sourceId?-1:1);
        const {ttlSeconds} = this.duration(tenant);
        const items = [];
        for (const line of lines.slice(0,limit)) {
          const item = await this.position(tx,tenant,line,false);
          const allowed = (action: "hold"|"release") => actor.owner ? actor.elevated :
            !!line.grants[actor.membershipId]?.includes(action);
          items.push({...await snapshot(tx,this.ledger,tenant,line,item,ttlSeconds,at),onePiece:item.onePiece,
            canHold:allowed("hold") && this.policy.accepting(tenant),canRelease:allowed("release")});
        }
        return {items,checkedAt,nextCursor:lines.length>limit ? encode(lines[limit-1]!.sourceId) : null};
      }
      if (!selected && !actor.owner) throw new ForbiddenException();
      const branch = selected?.branchId ?? identifier(branchId,"branchId",true);
      const location = selected?.locationId ?? identifier(locationId,"locationId",true);
      await this.ledger.check(tx,tenant,branch,location,false);
      const {rows} = await tx.query<Row>("SELECT "+fields+` FROM reservations
        WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 AND source_type='SOCIAL'
          AND ($4::uuid IS NULL OR source_id=$4 AND variant_id=$9)
          AND ($5::uuid IS NULL OR maker_membership_id=$5)
          AND ($6::text IS NULL OR $6=CASE WHEN state='ACTIVE' AND expires_at<=$7 THEN 'EXPIRED' ELSE state END)
          AND ($8::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM reservations WHERE tenant_id=$1 AND id=$8))
        ORDER BY created_at DESC,id DESC LIMIT $10`,
      [tenant,branch,location,source,actor.owner?null:actor.membershipId,state,at,after||null,selected?.variantId,limit+1]);
      return {items:rows.slice(0,limit).map(r=>view(r,at)),checkedAt,nextCursor:rows.length>limit ? encode(rows[limit-1]!.id) : null};
    });
  }
}
