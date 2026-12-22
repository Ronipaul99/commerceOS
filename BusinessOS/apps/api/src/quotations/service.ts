import {ForbiddenException,HttpException,NotFoundException,ServiceUnavailableException} from "@nestjs/common";
import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {RequestContext} from "@businessos/execution-context";
import {invalid,requireCurrentVersion,requireMatchingFingerprint} from "../http/contract.js";
import {mac,uuid} from "../owner-auth/crypto.js";
import type {OwnerIdentity} from "../owner-auth/service.js";
import type {Sql} from "../owner-auth/types.js";
import type {WorkspaceService} from "../workspaces/service.js";
import type {Customers} from "../customers/service.js";
import {id,record} from "../customers/model.js";
import {conflict,reject} from "../catalog-products/model.js";
import type {PricingService} from "../pricing/service.js";
import type {Ledger} from "../inventory/ledger.js";
import {amount,scaled} from "../inventory/model.js";
import {balances} from "../inventory/queries.js";
import {clock} from "../inventory/reservation-model.js";
import {changed,confirm,terms} from "./model.js";
import type {Action,Policy,Terms} from "./model.js";

type Auth=RequestContext["auth"];
type Scope=Awaited<ReturnType<WorkspaceService["lockOnboarding"]>> & {tx:Sql};
type Price=Awaited<ReturnType<PricingService["quotation"]>>;
type Snapshot=Omit<Price,"proof"|"lines"> & {lines:(Price["lines"][number]&{sku:string;unit:string})[];
  depositMinor:string|null;shippingMinor:string;delivery:"PICKUP"};
type Receipt={id:string;version:number;revision:number;commandId:string|null};
type Row=Receipt & {branch_id:string;location_id:string;customer_id:string;state:string;valid_until:Date;snapshot:Snapshot;expired:boolean};
const select=`SELECT q.*,v.snapshot,v.valid_until,v.valid_until<=clock_timestamp() AS expired,a.command_id AS "commandId"
  FROM quotations q JOIN quotation_versions v ON v.tenant_id=q.tenant_id AND v.quotation_id=q.id AND v.revision=q.revision
  JOIN quotation_actions a ON a.tenant_id=q.tenant_id AND a.quotation_id=q.id AND a.version=q.version`;

export class Quotations{
  constructor(private readonly identity:OwnerIdentity,private readonly workspace:WorkspaceService,
    private readonly customers:Customers,private readonly enabled:(tenant:string)=>boolean,
    private readonly policy:Policy,private readonly pricing:PricingService,private readonly ledger:Ledger){}

  private async scoped<T>(auth:Auth,run:(s:Scope)=>Promise<T>){
    if(!this.enabled(auth.tenantId)||!this.ledger.policy.enabled(auth.tenantId))throw new NotFoundException();
    if(!await this.identity.limit("quotations:"+auth.tenantId+":"+auth.principal.id,120,60))throw new HttpException("Too many requests",429);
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
    return mac(this.identity.keys.lookup,"quotation",tenant,...items).toString("hex");
  }

  private async branches(s:Scope){
    const {rows}=await s.tx.query<{id:string;name:string;locationId:string}>(`SELECT id,name,primary_location_id AS "locationId"
      FROM branches WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY name,id FOR SHARE`,[s.tenantId]);
    return rows.filter(b=>this.policy(s.tenantId,s.membershipId,b.id));
  }

  private async branch(s:Scope,branch:string){
    const found=(await this.branches(s)).find(b=>b.id===branch);
    if(!found)throw new NotFoundException();
    return found;
  }

  options(auth:Auth,input:unknown){
    const {query=""}=record(input,["query"]);
    if(typeof query!=="string"||query.length>80)invalid("query");
    return this.scoped(auth,async s=>{
      const branches=await this.branches(s);
      if(!branches.length)return {branches,products:[],more:false};
      const {rows}=await s.tx.query<{id:string;sku:string;label:string}>(`SELECT v.id,v.normalized_sku AS sku,v.label
        FROM catalog_variants v JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
        WHERE v.tenant_id=$1 AND v.status='ACTIVE' AND p.status='ACTIVE'
        AND strpos(lower(v.normalized_sku||' '||v.label),lower($2))>0 ORDER BY v.normalized_sku,v.id LIMIT 51`,[s.tenantId,query.trim()]);
      return {branches,products:rows.slice(0,50),more:rows.length>50};
    });
  }

  private async find(s:Scope,target:string){
    const row=(await s.tx.query<Row>(select+" WHERE q.tenant_id=$1 AND q.id=$2 FOR UPDATE OF q",[s.tenantId,target])).rows[0];
    if(!row)throw new NotFoundException();
    return row;
  }

  private async summary(s:Scope,row:Row){
    const c=await this.customers.enquiryReference(s.tx,s.tenantId,row.branch_id,row.customer_id);
    return {id:row.id,revision:row.revision,version:row.version,commandId:row.commandId,
      state:row.expired && !row.commandId?"EXPIRED":row.state,validUntil:row.valid_until.toISOString(),
      branchId:row.branch_id,customerId:row.customer_id,canonicalId:c.canonicalId,customerName:c.name,
      locationId:row.location_id,subtotalMinor:row.snapshot.subtotalMinor,payableMinor:row.snapshot.payableMinor};
  }

  list(auth:Auth,input:unknown){
    const q=record(input,["branchId","customerId","cursor"]),branch=id(q.branchId);
    return this.scoped(auth,async s=>{
      await this.branch(s,branch);
      const customer=q.customerId===undefined?null:(await this.customers.enquiryReference(s.tx,s.tenantId,branch,id(q.customerId))).canonicalId;
      const sign=(value:string)=>value+"."+this.hash(s.tenantId,"page",s.membershipId,branch,customer??"",value);
      const after=q.cursor===undefined?null:id(String(q.cursor).slice(0,36));
      if(after && q.cursor!==sign(after))invalid("cursor");
      const {rows}=await s.tx.query<Row>(select+` WHERE q.tenant_id=$1 AND q.branch_id=$2
        AND ($3::uuid IS NULL OR customer_root($1,$2,q.customer_id)=$3)
        AND ($4::uuid IS NULL OR q.id<$4) ORDER BY q.id DESC LIMIT 21`,[s.tenantId,branch,customer,after]);
      const items=[];
      for(const row of rows.slice(0,20))items.push(await this.summary(s,row));
      return {items,nextCursor:rows.length>20?sign(rows[19]!.id):null};
    });
  }

  detail(auth:Auth,target:string,input:unknown){
    const {before}=record(input,["before"]);
    if(before!==undefined&&(typeof before!=="string"||!/^[1-9]\d{0,8}$/.test(before)))invalid("before");
    return this.scoped(auth,async s=>{
      const row=await this.find(s,target);
      await this.branch(s,row.branch_id);
      const {rows}=await s.tx.query<{version:number}>(`SELECT a.version,a.action,a.revision,a.created_at AS at,
        a.member_id AS "actorId",v.valid_until AS "validUntil",v.snapshot FROM quotation_actions a JOIN quotation_versions v
        USING(tenant_id,quotation_id,revision) WHERE a.tenant_id=$1 AND a.quotation_id=$2 AND ($3::int IS NULL OR a.version<$3)
        ORDER BY a.version DESC LIMIT 11`,[s.tenantId,target,before??null]);
      return {summary:await this.summary(s,row),snapshot:row.snapshot,history:rows.slice(0,10),nextBefore:rows.length>10?rows[9]!.version:null};
    });
  }

  private async evaluate(s:Scope,auth:Auth,branchId:string,location:string,body:Terms,action:Action):Promise<Snapshot>{
    const {tx,tenantId:tenant}=s;
    await this.ledger.check(tx,tenant,branchId,location,false);
    const items=await this.ledger.products.stockItems(tx,tenant,body.lines.map(l=>l.variantId));
    const units=new Map<string,{sku:string;unit:string}>();
    for(const line of body.lines){
      const item=items.find(i=>i.id===line.variantId);
      if(!item || !item.active)throw new NotFoundException();
      const config=this.ledger.unit(tenant,item);
      const qty=amount(line.quantity,config.scale);
      if(item.onePiece && qty!==100000000n)reject("quantity","This SKU is sold individually.");
      units.set(item.id,{sku:item.sku,unit:config.unit});
      if(action==="CONVERT"){
        const stock=await balances(tx,tenant,item,config);
        const {available}=stock.at(branchId,location);
        if(!stock.valid||available===null)conflict("STOCK_MISMATCH","Review stock before conversion.");
        if(qty>scaled(available))conflict("INSUFFICIENT_STOCK","Insufficient available stock for "+item.sku+". Review quantities.");
      }
    }
    const input={branchId,channelCode:"DIRECT",lines:body.lines};
    const result=await this.pricing.quotation(tx,auth,input);
    const priced=action==="ACCEPT"||action==="CONVERT"?
      (await this.pricing.reprice(tx,auth,{...input,priorProof:result.proof})).preview:result;
    const {currency,exponent,policyVersion,evaluatedAt,lines,subtotalMinor,discountMinor,taxMinor,payableMinor,taxStatus}=priced;
    if(body.depositMinor && (!payableMinor || BigInt(body.depositMinor)>BigInt(payableMinor)))
      reject("depositMinor","The requested deposit must fit within a configured total.");
    return {currency,exponent,policyVersion,evaluatedAt,subtotalMinor,discountMinor,taxMinor,payableMinor,taxStatus,
      lines:lines.map(l=>({...l,...units.get(l.variantId)!})),shippingMinor:"0",delivery:"PICKUP",depositMinor:body.depositMinor};
  }

  save(auth:Auth,input:unknown,key:string,request:string,action:Action,target=randomUUID() as string,match?:unknown){
    const draft=action==="CREATE"||action==="REVISE"?terms(input,action==="CREATE"):null;
    const payload=draft??confirm(input);
    return this.scoped(auth,async s=>{
      const {tx,tenantId:tenant,membershipId:member,userId:user}=s;
      const row=action==="CREATE"?null:await this.find(s,target);
      const branch=await this.branch(s,row?.branch_id??draft!.branchId!);
      const digest=this.hash(tenant,"key",member,key);
      const fingerprint=this.hash(tenant,"command",JSON.stringify([action,row?.id,match,payload]));
      const prior=(await tx.query<Receipt & {fingerprint:string}>(`SELECT quotation_id AS id,version,revision,
        command_id AS "commandId",fingerprint FROM quotation_actions WHERE tenant_id=$1 AND member_id=$2 AND key_digest=$3`,
      [tenant,member,digest])).rows[0];
      if(prior){
        requireMatchingFingerprint(prior.fingerprint,fingerprint);
        return {id:prior.id,version:prior.version,revision:prior.revision,commandId:prior.commandId};
      }
      if(row)requireCurrentVersion(match,row.version);
      if(row?.state==="HANDOFF")changed("This revision already has a draft order command.");
      if(action==="CONVERT" && row?.state!=="ACCEPTED")changed("Record customer acceptance for this revision first.");
      if(action==="ACCEPT" && row?.state!=="DRAFT")changed("Review the current quotation.");
      if(!draft && row?.expired)changed("This quotation expired. Revise the terms and record acceptance again.");
      if(row && branch.locationId!==row.location_id)changed("The pickup location has changed. Create a new quotation.");
      const customerId=row?.customer_id??draft!.customerId!;
      const customer=await this.customers.enquiryReference(tx,tenant,branch.id,customerId);
      const body=draft??{validUntil:row!.valid_until.toISOString(),depositMinor:row!.snapshot.depositMinor,
        lines:row!.snapshot.lines.map(({variantId,quantity})=>({variantId,quantity}))};
      const snapshot=await this.evaluate(s,auth,branch.id,branch.locationId,body,action);
      // Compare all monetary terms, policy, price versions and unit snapshots independently of evaluation time.
      if(!draft && !isDeepStrictEqual({...snapshot,evaluatedAt:row!.snapshot.evaluatedAt},row!.snapshot))
        conflict("PRICE_CHANGED","Prices or terms changed. Revise and record acceptance again.");
      const version=(row?.version??0)+1,revision=(row?.revision??0)+(draft?1:0);
      const state=draft?"DRAFT":action==="ACCEPT"?"ACCEPTED":"HANDOFF";
      const commandId=action==="CONVERT"?randomUUID():null;
      const event=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
      const at=await clock(tx);
      if(new Date(body.validUntil)<=at)changed("Choose a future validity date. Expired quotations need a revision.");
      if(!row){
        await tx.query(`INSERT INTO quotations(tenant_id,id,branch_id,location_id,customer_id,state,revision,version)
          VALUES($1,$2,$3,$4,$5,'DRAFT',1,1)`,[tenant,target,branch.id,branch.locationId,customerId]);
      }else{
        await tx.query("UPDATE quotations SET state=$3,version=$4,revision=$5 WHERE tenant_id=$1 AND id=$2",
          [tenant,target,state,version,revision]);
      }
      if(draft){
        await tx.query(`INSERT INTO quotation_versions(tenant_id,quotation_id,revision,valid_until,snapshot)
          VALUES($1,$2,$3,$4,$5)`,[tenant,target,revision,body.validUntil,snapshot]);
        await tx.query(`INSERT INTO quote_lines(tenant_id,quotation_id,revision,position,variant_id,price_id,sku,unit,quantity,unit_minor)
          SELECT $1,$2,$3,n,(l->>'variantId')::uuid,(l->>'priceId')::uuid,l->>'sku',l->>'unit',(l->>'quantity')::numeric,l->>'unitMinor'
          FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS items(l,n)`,[tenant,target,revision,JSON.stringify(snapshot.lines)]);
      }
      const command=commandId?{id:commandId,type:"CREATE_ORDER_DRAFT",source:"MANUAL",channelCode:"DIRECT",branchId:branch.id,
        locationId:branch.locationId,quotationId:target,acceptedRevision:revision,customerId,canonicalId:customer.canonicalId,
        actorId:member,checkedAt:at.toISOString(),validUntil:body.validUntil,snapshot}:null;
      await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
        aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES($1,$2,$3,'crm.quotation_changed',1,'QUOTATION',$4,$5,$6,$7,$8,'quotation-verification')`,
        [event,tenant,branch.id,target,version,correlation,commandId??target,{quotationId:target,action,revision}]);
      await tx.query(`INSERT INTO quotation_actions(tenant_id,quotation_id,revision,version,action,member_id,user_id,
        request_id,event_id,key_digest,fingerprint,command_id,order_command,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [tenant,target,revision,version,action,member,user,correlation,event,digest,fingerprint,commandId,command,at]);
      return {id:target,version,revision,commandId};
    });
  }
}
