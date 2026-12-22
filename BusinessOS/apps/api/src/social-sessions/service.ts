import {ForbiddenException,HttpException,NotFoundException,ServiceUnavailableException} from "@nestjs/common";
import {randomUUID} from "node:crypto";
import type {RequestContext} from "@businessos/execution-context";
import {invalid,requireCurrentVersion,requireMatchingFingerprint} from "../http/contract.js";
import {mac,seal,unseal,uuid} from "../owner-auth/crypto.js";
import type {OwnerIdentity} from "../owner-auth/service.js";
import type {Sql} from "../owner-auth/types.js";
import type {WorkspaceService} from "../workspaces/service.js";
import type {Customers} from "../customers/service.js";
import {id,record} from "../customers/model.js";
import type {Ledger} from "../inventory/ledger.js";
import type {Reservations} from "../inventory/reservations.js";
import {balances} from "../inventory/queries.js";
import {clock,same} from "../inventory/reservation-model.js";
import type {Row as Reservation} from "../inventory/reservation-model.js";
import {changed,parse} from "./model.js";
import type {Action,SocialPolicy} from "./model.js";

type Auth=RequestContext["auth"];
export type Scope=Awaited<ReturnType<WorkspaceService["lockOnboarding"]>> & {tx:Sql};
type Session={id:string;version:number;branch_id:string;location_id:string;host_id:string;channel:string;
  metadata:Buffer;started_at:Date;ended_at:Date|null};
type Entry={version:number;assignee_id:string;variant_id:string;sku:string};
type Booking=Entry & {customer_id:string;reservation_id:string;created_at:Date;expires_at:Date;quantity:string;unit:string;state:string;note:Buffer};
type Receipt={id:string;version:number;reservationId:string|null;expiresAt:string|null};
const bookings=` FROM social_session_actions a JOIN reservations r ON r.tenant_id=a.tenant_id AND r.id=a.reservation_id
  WHERE a.tenant_id=$1 AND a.session_id=$2 AND a.action='HOLD'`;
const purpose=(tenant:string,target:string)=>"social:"+tenant+":"+target;

export async function sessionSource(tx:Sql,tenant:string,row:Reservation){
  return !!(await tx.query("SELECT 1 FROM social_session_actions WHERE tenant_id=$1 AND reservation_id=$2 AND event_id=$3",
    [tenant,row.id,row.sourceId])).rows.length;
}

export class SocialSessions {
  constructor(private readonly identity:OwnerIdentity,private readonly workspace:WorkspaceService,
    private readonly customers:Customers,private readonly enabled:(tenant:string)=>boolean,
    private readonly policy:SocialPolicy,private readonly ledger:Ledger,private readonly holds:Reservations,
    private readonly linked?:(tx:Sql,tenant:string,branch:string,id:string,source:string,request:string)=>Promise<void>){}

  async scoped<T>(auth:Auth,run:(s:Scope)=>Promise<T>,booking=false){
    const tenant=auth.tenantId;
    if(!this.enabled(tenant)||!this.ledger.policy.enabled(tenant)||!this.ledger.policy.reservations?.enabled(tenant))
      throw new NotFoundException();
    if(!await this.identity.limit("social:"+tenant+":"+auth.principal.id,120,60) ||
      (booking && !await this.identity.limit("social-holds:"+tenant,120,60)))throw new HttpException("Too many requests",429);
    try{
      return await this.identity.db.transaction(async tx=>{
        await tx.query("SET LOCAL lock_timeout='2s'");
        await tx.query("SET LOCAL statement_timeout='3s'");
        await tx.query("SET LOCAL transaction_timeout='5s'");
        const owner=await this.workspace.lockOnboarding(tx,auth);
        if(!owner.elevated||owner.tenantStatus!=="ACTIVE")throw new ForbiddenException();
        return run({...owner,tx});
      });
    }catch(e){
      if(/^(08|55P03|57014|57P01|40P01|40001|25P04|ECONN|ETIMEDOUT)/.test((e as {code?:string}).code??""))
        throw new ServiceUnavailableException();
      throw e;
    }
  }

  private hash(tenant:string,...items:string[]){
    return mac(this.identity.keys.lookup,"live-session",tenant,...items).toString("hex");
  }

  private async branches(s:Scope){
    const {rows}=await s.tx.query<{id:string;name:string;locationId:string}>(`SELECT id,name,primary_location_id AS "locationId"
      FROM branches WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY name,id FOR SHARE`,[s.tenantId]);
    return rows.filter(b=>this.policy(s.tenantId,s.membershipId,b.id));
  }

  async branch(s:Scope,branch:string){
    const found=(await this.branches(s)).find(b=>b.id===branch);
    if(!found)throw new NotFoundException();
    return found;
  }

  private async people(s:Scope,branch:string){
    const {rows}=await s.tx.query<{id:string;user_id:string}>(`SELECT m.id,m.user_id FROM role_assignments r
      JOIN tenant_memberships m ON m.tenant_id=r.tenant_id AND m.id=r.membership_id AND m.user_id=r.user_id
      JOIN users u ON u.id=m.user_id WHERE r.tenant_id=$1 AND r.branch_id=$2 AND r.role_code='CASHIER_SALES'
      AND r.role_revision=1 AND r.status='ACTIVE' AND (r.expires_at IS NULL OR r.expires_at>clock_timestamp())
      AND m.kind='MEMBER' AND m.status='ACTIVE' AND m.verified_at IS NOT NULL AND u.status='ACTIVE'
      ORDER BY m.id FOR SHARE OF r,m,u`,[s.tenantId,branch]);
    return [{id:s.membershipId,user_id:s.userId},...rows];
  }

  options(auth:Auth,input:unknown){
    const {branchId,query=""}=record(input,["branchId","query"]);
    if(typeof query!=="string"||query.length>80)invalid("query");
    return this.scoped(auth,async s=>{
      const branches=await this.branches(s),self=s.membershipId;
      const result={branches:branches.map(({id,name})=>({id,name})),self};
      if(branchId===undefined)return {...result,assignees:[],products:[],more:false};
      const target=id(branchId),branch=branches.find(b=>b.id===target);
      if(!branch)throw new NotFoundException();
      const assignees=(await this.people(s,target)).map(m=>({id:m.id,label:m.id===self?"Me":"Sales "+m.id.slice(0,8)}));
      const ids=this.ledger.policy.reservations!.lines(s.tenantId).filter(l=>l.branchId===target && l.locationId===branch.locationId)
        .map(l=>l.variantId);
      const {rows}=await s.tx.query<{id:string;sku:string}>(`SELECT v.id,v.normalized_sku AS sku
        FROM catalog_variants v JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
        WHERE v.tenant_id=$1 AND v.status='ACTIVE' AND p.status='ACTIVE' AND v.id=ANY($2::uuid[])
        AND strpos(lower(v.normalized_sku||' '||v.label),lower($3))>0 ORDER BY v.normalized_sku,v.id LIMIT 51`,[s.tenantId,ids,query.trim()]);
      return {...result,assignees,products:rows.slice(0,50),more:rows.length>50};
    });
  }

  private async find(s:Scope,target:string){
    const row=(await s.tx.query<Session>("SELECT * FROM social_sessions WHERE tenant_id=$1 AND id=$2 FOR UPDATE",
      [s.tenantId,target])).rows[0];
    if(!row)throw new NotFoundException();
    return row;
  }

  private summary(tenant:string,row:Session){
    const {reference,link}=unseal<{reference:string;link:string}>(this.identity.keys.sealing,purpose(tenant,row.id),row.metadata);
    return {summary:{id:row.id,version:row.version,channel:row.channel,branchId:row.branch_id,hostId:row.host_id,
      reference,startedAt:row.started_at.toISOString(),endedAt:row.ended_at?.toISOString()??null},link};
  }

  list(auth:Auth,input:unknown){
    const q=record(input,["branchId","cursor"]),branch=id(q.branchId);
    return this.scoped(auth,async s=>{
      await this.branch(s,branch);
      const sign=(value:string)=>value+"."+this.hash(s.tenantId,"list",s.membershipId,branch,value);
      const after=q.cursor===undefined?null:id(String(q.cursor).slice(0,36));
      if(after && q.cursor!==sign(after))invalid("cursor");
      const {rows}=await s.tx.query<Session>(`SELECT * FROM social_sessions WHERE tenant_id=$1 AND branch_id=$2 AND
        ($3::uuid IS NULL OR (started_at,id)<(SELECT started_at,id FROM social_sessions WHERE tenant_id=$1 AND id=$3))
        ORDER BY started_at DESC,id DESC LIMIT 21`,[s.tenantId,branch,after]);
      return {items:rows.slice(0,20).map(r=>this.summary(s.tenantId,r).summary),nextCursor:rows.length>20?sign(rows[19]!.id):null};
    });
  }

  private async queue(s:Scope,target:string){
    return (await s.tx.query<Entry>(`SELECT version,variant_id,sku,assignee_id FROM social_session_actions
      WHERE tenant_id=$1 AND session_id=$2 AND action='QUEUE' ORDER BY version`,[s.tenantId,target])).rows;
  }

  detail(auth:Auth,target:string,input:unknown){
    const {before}=record(input,["before"]);
    if(before!==undefined&&(typeof before!=="string"||!/^[1-9]\d{0,8}$/.test(before)))invalid("before");
    return this.scoped(auth,async s=>{
      const {tx,tenantId:tenant}=s,session=await this.find(s,target);
      const {branch_id:branch,location_id:location}=session;
      await this.branch(s,branch);
      await this.ledger.check(tx,tenant,branch,location,false);
      const policy=this.ledger.policy.reservations!,ttlSeconds=policy.policy(tenant)?.ttlSeconds;
      if(!ttlSeconds)throw new ServiceUnavailableException();
      const entries=await this.queue(s,target);
      const items=await this.ledger.products.stockItems(tx,tenant,entries.map(r=>r.variant_id));
      const at=await clock(tx),queue=[];
      const lines=policy.lines(tenant);
      for(const entry of entries){
        const item=items.find(i=>i.id===entry.variant_id);
        const current={version:entry.version,sku:entry.sku,variantId:entry.variant_id,assigneeId:entry.assignee_id};
        if(!item?.active || !this.ledger.policy.unitFor(tenant,item.id)){
          queue.push({...current,onHand:null,reserved:null,available:null,allocated:null,unit:"",enabled:false});continue;
        }
        const {unit,onHand,reserved,allocated,available}=(await balances(tx,tenant,item,this.ledger.unit(tenant,item),at)).at(branch,location);
        const enabled=policy.accepting(tenant)&&available!==null&&available!=="0"&&lines.some(l=>same(l,{branchId:branch,
          locationId:location,variantId:item.id}));
        queue.push({...current,unit,onHand,reserved,allocated,available,enabled});
      }
      const report=(await tx.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE r.state='ACTIVE' AND r.expires_at>$3)::int AS active,
        count(*) FILTER (WHERE r.state='RELEASED')::int AS released,
        count(*) FILTER (WHERE r.state='EXPIRED' OR r.state='ACTIVE' AND r.expires_at<=$3)::int AS expired,
        count(*) FILTER (WHERE r.state='CONSUMED')::int AS consumed`+bookings,[tenant,target,at])).rows[0];
      const {rows}=await tx.query<Booking>(`SELECT a.*,r.expires_at,trim_scale(r.quantity)::text AS quantity,r.unit,r.state`+
        bookings+" AND ($3::int IS NULL OR a.version<$3) ORDER BY a.version DESC LIMIT 21",[tenant,target,before??null]);
      const timeline=[];
      for(const r of rows.slice(0,20)){
        const customer=await this.customers.enquiryReference(tx,tenant,branch,r.customer_id);
        timeline.push({version:r.version,at:r.created_at.toISOString(),customerId:r.customer_id,customerName:customer.name,
          assigneeId:r.assignee_id,sku:r.sku,quantity:r.quantity,unit:r.unit,reservationId:r.reservation_id,
          expiresAt:r.expires_at.toISOString(),state:r.state==="ACTIVE"&&r.expires_at<=at?"EXPIRED":r.state,
          note:unseal<string>(this.identity.keys.sealing,purpose(tenant,target)+":"+r.version,r.note)});
      }
      return {...this.summary(tenant,session),checkedAt:at.toISOString(),ttlSeconds,queue,report,timeline,
        nextBefore:rows.length>20?rows[19]!.version:null};
    });
  }

  save(auth:Auth,input:unknown,key:string,request:string,action:Action,target=randomUUID() as string,match?:unknown){
    const body=parse(action,input);
    return this.scoped(auth,async s=>{
      const {tx,tenantId:tenant,membershipId:member,userId:user}=s;
      const row=body.action==="START"?null:await this.find(s,target);
      const branch=await this.branch(s,body.action==="START"?body.branchId:row!.branch_id);
      const digest=this.hash(tenant,"key",member,key);
      const fingerprint=this.hash(tenant,"command",JSON.stringify([row?.id,match,body]));
      const prior=(await tx.query<Receipt & {fingerprint:string}>(`SELECT a.session_id AS id,a.version,a.reservation_id AS "reservationId",
        r.expires_at AS "expiresAt",a.fingerprint FROM social_session_actions a LEFT JOIN reservations r
        ON r.tenant_id=a.tenant_id AND r.id=a.reservation_id WHERE a.tenant_id=$1 AND a.actor_id=$2 AND a.key_digest=$3`,
      [tenant,member,digest])).rows[0];
      if(prior){
        requireMatchingFingerprint(prior.fingerprint,fingerprint);
        return {id:prior.id,version:prior.version,reservationId:prior.reservationId,expiresAt:prior.expiresAt};
      }
      if(row && action!=="CLOSE" && row.host_id!==member)throw new ForbiddenException();
      if(row)requireCurrentVersion(match,row.version);
      if(row?.ended_at)changed("The session is closed. Review its report.");
      const version=(row?.version??0)+1,event=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
      const secret=this.identity.keys.sealing,scope=purpose(tenant,target);
      let assignee:{id:string;user_id:string}|undefined,variant:string|undefined,sku:string|undefined;
      let reservationId:string|null=null,expiresAt:string|null=null;
      if(body.action==="QUEUE"||body.action==="HOLD"){
        assignee=(await this.people(s,branch.id)).find(m=>m.id===body.assigneeId);
        if(!assignee)changed("Select a current salesperson for this branch.");
        const locationId=row!.location_id;
        const entries=await this.queue(s,target);
        if(body.action==="QUEUE"){
          if(entries.length>=20)changed("This session already has 20 queued products.");
          if(entries.some(e=>e.variant_id===body.variantId))changed("This SKU is already queued.");
          const item=(await this.ledger.products.stockItems(tx,tenant,[body.variantId]))[0];
          if(!item?.active || !this.ledger.policy.reservations!.lines(tenant).some(l=>same(l,
            {branchId:branch.id,locationId,variantId:body.variantId})))throw new NotFoundException();
          this.ledger.unit(tenant,item);
          variant=item.id;sku=item.sku;
        }else{
          const entry=entries.find(e=>e.version===body.queueVersion);
          if(!entry)throw new NotFoundException();
          variant=entry.variant_id;sku=entry.sku;
          const customer=await this.customers.enquiryReference(tx,tenant,branch.id,body.customerId);
          if((await tx.query("SELECT 1"+bookings+` AND a.variant_id=$3 AND r.state='ACTIVE'
            AND r.expires_at>clock_timestamp() AND customer_root(a.tenant_id,a.branch_id,a.customer_id)=$4 LIMIT 1`,
            [tenant,target,variant,customer.canonicalId])).rows.length)changed("This customer already has an active hold for this item.");
          const result=await this.holds.sessionHold(tx,{tenantId:tenant,membershipId:member,userId:user,owner:true,elevated:s.elevated,branches:[]},
            {branchId:branch.id,locationId,variantId:variant},event,body.quantity,correlation);
          reservationId=result.reservation.id;expiresAt=result.reservation.expiresAt;
        }
      }
      const at=await clock(tx);
      if(body.action==="START"){
        await tx.query(`INSERT INTO social_sessions(tenant_id,id,branch_id,location_id,host_id,host_user,channel,metadata,started_at,version)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,1)`,[tenant,target,branch.id,branch.locationId,member,user,body.channel,
          seal(secret,scope,{reference:body.reference,link:body.link}),at]);
      }else{
        await tx.query("UPDATE social_sessions SET version=$3,ended_at=$4 WHERE tenant_id=$1 AND id=$2",
          [tenant,target,version,action==="CLOSE"?at:null]);
      }
      await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
        aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES($1,$2,$3,'social.session_changed',1,'SOCIAL_SESSION',$4,$5,$6,$7,$8,'social-verification')`,
        [event,tenant,branch.id,target,version,correlation,reservationId??target,{sessionId:target,action}]);
      await tx.query(`INSERT INTO social_session_actions(tenant_id,session_id,branch_id,version,action,actor_id,actor_user,
        assignee_id,assignee_user,variant_id,sku,queue_version,customer_id,reservation_id,note,created_at,key_digest,fingerprint,event_id,request_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [tenant,target,branch.id,version,action,member,user,assignee?.id,assignee?.user_id,variant,sku,
          body.action==="HOLD"?body.queueVersion:null,body.action==="HOLD"?body.customerId:null,reservationId,
          body.action==="HOLD"?seal(secret,scope+":"+version,body.note):null,at,digest,fingerprint,event,correlation]);
      if(reservationId)await this.linked?.(tx,tenant,branch.id,reservationId,event,correlation);
      return {id:target,version,reservationId,expiresAt};
    },action==="HOLD");
  }
}
