import {HttpException,NotFoundException,ServiceUnavailableException} from "@nestjs/common";
import {randomUUID} from "node:crypto";
import type {RequestContext} from "@businessos/execution-context";
import {invalid,requireCurrentVersion,requireMatchingFingerprint} from "../http/contract.js";
import {mac,uuid} from "../owner-auth/crypto.js";
import type {OwnerIdentity} from "../owner-auth/service.js";
import type {Sql} from "../owner-auth/types.js";
import {id,record} from "../customers/model.js";
import type {Customers} from "../customers/service.js";
import {conflict,reject} from "../catalog-products/model.js";
import type {SocialSessions,Scope} from "../social-sessions/service.js";
import type {Ledger} from "../inventory/ledger.js";
import type {Reservations} from "../inventory/reservations.js";
import type {Binding,ReservationFixture,State} from "../inventory/reservation-model.js";
import {clock} from "../inventory/reservation-model.js";
import {balances} from "../inventory/queries.js";
import {snapshot} from "../inventory/reservation-journal.js";
import type {PricingService} from "../pricing/service.js";
import {bookingEvent} from "./verification.js";

type Auth=RequestContext["auth"];
export type BookingPolicy={enabled:(tenant:string)=>boolean;destination:(tenant:string)=>boolean};
type Action="CONVERT"|"CANCEL"|"REQUEST";
type Row={id:string;version:number;branch_id:string;session_id:string;source_event_id:string;
  customer_id:string;assignee_id:string;variant_id:string;sku:string;location_id:string;quantity:string;unit:string;
  state:State;expires_at:Date;reservation_version:number;allocation_line_id:string|null;
  requested:{amountMinor:string;recordedAt:string;actorId:string;currency:"INR"}|null};

const select=`SELECT b.*,h.customer_id,h.assignee_id,h.sku,r.variant_id,r.location_id,r.unit,
  trim_scale(r.quantity)::text AS quantity,r.state,r.expires_at,r.version AS reservation_version,
  r.allocation_line_id,p.receipt->'request' AS requested FROM social_bookings b
  JOIN social_session_actions h ON h.tenant_id=b.tenant_id AND h.event_id=b.source_event_id
  JOIN reservations r ON r.tenant_id=b.tenant_id AND r.id=b.id
  LEFT JOIN social_booking_actions p ON p.tenant_id=b.tenant_id AND p.booking_id=b.id AND p.action='REQUEST'
  WHERE b.tenant_id=$1`;
const effective=(row:Row,at:Date)=>row.state==="ACTIVE" && row.expires_at<=at?"EXPIRED":row.state;
const expired=():never=>conflict("RESERVATION_EXPIRED","Hold expired. Refresh stock before booking again.");

export function parseBooking(action:Action,input:unknown){
  const data=record(input,action==="REQUEST"?["amountMinor","priceProof"]:action==="CANCEL"?["confirmed"]:["priceProof","confirmed"]);
  if(action!=="REQUEST" && data.confirmed!==true)invalid("confirmed");
  if(action==="CANCEL")return {action} as const;
  const proof=data.priceProof;
  if(typeof proof!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(proof))invalid("priceProof");
  if(action==="CONVERT")return {action,proof} as const;
  const amount=data.amountMinor;
  if(typeof amount!=="string"||!/^[1-9][0-9]{0,18}$/.test(amount)||BigInt(amount)>9223372036854775807n)invalid("amountMinor");
  return {action,proof,amount} as const;
}

// A booking grant is valid for exactly one binding on the caller's transaction.
// Normal configured sources continue through the existing authorization policy.
export function bookingDestination(policy:ReservationFixture,config:BookingPolicy){
  const grants=new WeakMap<object,{tx:Sql;binding:Binding}>();
  const scoped:ReservationFixture=Object.create(policy);
  scoped.bookingGrant=(tx,caller,binding)=>{
    const grant=typeof caller==="object" && caller!==null?grants.get(caller):undefined;
    return grant?.tx===tx && grant.binding===binding;
  };
  scoped.authorize=async(tx,caller,binding,operation)=>{
    const grant=typeof caller==="object"&&caller!==null?grants.get(caller):undefined;
    if(!grant)return policy.authorize(tx,caller,binding,operation);
    return operation==="CONVERTED" && grant.tx===tx && grant.binding===binding &&
      config.enabled(binding.tenantId) && config.destination(binding.tenantId);
  };
  return {scoped,async allocate(holds:Reservations,tx:Sql,binding:Binding,key:string){
    const caller={};
    grants.set(caller,{tx,binding});
    try{return await holds.consume(tx,caller,binding,key);}finally{grants.delete(caller);}
  }};
}

export class SocialBookings {
  constructor(private readonly sessions:SocialSessions,private readonly customers:Customers,
    private readonly pricing:PricingService,private readonly ledger:Ledger,private readonly holds:Reservations,
    private readonly identity:OwnerIdentity,private readonly policy:BookingPolicy,
    private readonly destination:ReturnType<typeof bookingDestination>){}

  private scope<T>(auth:Auth,fn:(s:Scope)=>Promise<T>,write=false){
    if(!this.policy.enabled(auth.tenantId))throw new NotFoundException();
    return this.sessions.scoped(auth,fn,write);
  }

  private hash(tenant:string,...args:string[]){
    return mac(this.identity.keys.lookup,"social-booking",tenant,...args).toString("hex");
  }

  private async find(s:Scope,target:string,lock=false){
    const row=(await s.tx.query<Row>(select+" AND b.id=$2"+(lock?" FOR UPDATE OF b":""),[s.tenantId,target])).rows[0];
    if(!row)throw new NotFoundException();
    await this.sessions.branch(s,row.branch_id);
    await this.ledger.check(s.tx,s.tenantId,row.branch_id,row.location_id,false);
    return row;
  }

  private async summary(s:Scope,row:Row,at:Date){
    const customer=await this.customers.enquiryReference(s.tx,s.tenantId,row.branch_id,row.customer_id);
    return {id:row.id,version:row.version,branchId:row.branch_id,sessionId:row.session_id,customerId:row.customer_id,
      customerName:customer.name,assigneeId:row.assignee_id,sku:row.sku,quantity:row.quantity,unit:row.unit,
      state:effective(row,at),expiresAt:row.expires_at.toISOString()};
  }

  list(auth:Auth,input:unknown){
    const q=record(input,["branchId","sessionId","state","cursor"]),branch=id(q.branchId);
    const session=q.sessionId===undefined?null:id(q.sessionId),state=q.state??"ACTIVE";
    if(typeof state!=="string"||!["ACTIVE","RELEASED","EXPIRED","CONSUMED"].includes(state))invalid("state");
    return this.scope(auth,async s=>{
      await this.sessions.branch(s,branch);
      const sign=(value:string)=>value+"."+this.hash(s.tenantId,"list",s.membershipId,branch,session??"",state,value);
      const after=q.cursor===undefined?null:id(String(q.cursor).slice(0,36));
      if(after && q.cursor!==sign(after))invalid("cursor");
      const at=await clock(s.tx);
      const {rows}=await s.tx.query<Row>(select+` AND b.branch_id=$2 AND ($3::uuid IS NULL OR b.session_id=$3)
        AND CASE WHEN r.state='ACTIVE' AND r.expires_at<=$4 THEN 'EXPIRED' ELSE r.state END=$5
        AND ($6::uuid IS NULL OR (r.expires_at,r.id)>(SELECT expires_at,id FROM reservations WHERE tenant_id=$1 AND id=$6))
        ORDER BY r.expires_at,r.id LIMIT 21`,[s.tenantId,branch,session,at,state,after]);
      const items=[];
      for(const row of rows.slice(0,20))items.push(await this.summary(s,row,at));
      return {items,checkedAt:at.toISOString(),nextCursor:rows.length>20?sign(rows[19]!.id):null};
    });
  }

  private terms(row:Row){
    return {branchId:row.branch_id,channelCode:"SOCIAL",lines:[{variantId:row.variant_id,quantity:row.quantity}]};
  }

  detail(auth:Auth,target:string){
    return this.scope(auth,async s=>{
      const {tenantId:tenant,tx}=s,row=await this.find(s,target);
      const [item]=await this.ledger.products.stockItems(tx,tenant,[row.variant_id]);
      const active=item?.active && this.ledger.policy.unitFor(tenant,item.id);
      let price=null;
      if(active && row.state==="ACTIVE"){
        try{
          const quote=await this.pricing.quotation(tx,auth,this.terms(row));
          if(quote.payableMinor!==null && quote.currency==="INR" && quote.exponent===2)
            price={currency:"INR",exponent:2,payableMinor:quote.payableMinor,priceProof:quote.proof};
        }catch(e){
          if(!(e instanceof HttpException) || ![403,404,409,422].includes(e.getStatus()))throw e;
        }
      }
      const at=await clock(tx),summary=await this.summary(s,row,at);
      const position=active && item?(await balances(tx,tenant,item,this.ledger.unit(tenant,item),at)).at(row.branch_id,row.location_id):null;
      const {onHand=null,reserved=null,allocated=null,available=null}=position??{};
      const policy=this.ledger.policy.reservations!;
      const line=policy.lines(tenant).some(l=>l.branchId===row.branch_id && l.locationId===row.location_id && l.variantId===row.variant_id);
      const canCancel=summary.state==="ACTIVE" && line && available!==null;
      const priced=canCancel && !!price && policy.accepting(tenant);
      const canConvert=priced && this.policy.destination(tenant);
      return {...summary,locationId:row.location_id,variantId:row.variant_id,reservationVersion:row.reservation_version,
        checkedAt:at.toISOString(),expiryPending:summary.state!==row.state,onHand,reserved,allocated,available,
        price,request:row.requested,allocationLineId:row.allocation_line_id,canCancel,canConvert,
        canRequest:priced && !row.requested && BigInt(price!.payableMinor)>0n,
        reason:summary.state!=="ACTIVE"?summary.state:!canCancel?"STOCK_UNAVAILABLE":!price?"PRICE_UNAVAILABLE":
          !policy.accepting(tenant)?"POLICY_PAUSED":!canConvert?"DESTINATION_UNAVAILABLE":null};
    });
  }

  async command(auth:Auth,target:string,action:Action,input:unknown,key:string,match:unknown,request:string){
    const body=parseBooking(action,input);
    const result=await this.scope(auth,async s=>{
      const {tx,tenantId:tenant,membershipId:member,userId:user}=s;
      const row=await this.find(s,target,true);
      const digest=this.hash(tenant,"command",member,key);
      const fingerprint=this.hash(tenant,"input",JSON.stringify([target,match,body]));
      const prior=(await tx.query<{fingerprint:string;receipt:object}>(`SELECT fingerprint,receipt FROM social_booking_actions
        WHERE tenant_id=$1 AND actor_id=$2 AND key_digest=$3`,[tenant,member,digest])).rows[0];
      if(prior){requireMatchingFingerprint(prior.fingerprint,fingerprint);return prior.receipt;}
      requireCurrentVersion(match,row.version);
      if(row.state==="EXPIRED")expired();
      if(row.state!=="ACTIVE")conflict("BOOKING_CLOSED","This hold is no longer active. Refresh the booking.");
      const actor={tenantId:tenant,membershipId:member,userId:user,owner:true,elevated:s.elevated,branches:[]};
      const locked=await this.holds.bookingPosition(tx,tenant,target,actor);
      if(!locked)return null;
      const {row:hold,item,line}=locked;
      if(hold.sourceId!==row.source_event_id || hold.version!==row.reservation_version || hold.state!=="ACTIVE")
        conflict("BOOKING_CHANGED","Refresh this booking before continuing.");
      const correlation=uuid.test(request)?request:randomUUID(),version=row.version+1;
      let allocationLineId:string|null=null,requested=row.requested;
      let state:State="ACTIVE";
      if(body.action==="CANCEL"){
        const outcome=await this.holds.cancelBooking(tx,actor,target,hold.version,"booking/"+digest,correlation);
        if("expired" in outcome)return null;
        state="RELEASED";
      }else{
        if(!this.ledger.policy.reservations!.accepting(tenant))throw new ServiceUnavailableException();
        const {preview}=await this.pricing.reprice(tx,auth,{...this.terms(row),priorProof:body.proof});
        if(preview.currency!=="INR" || preview.exponent!==2 || preview.payableMinor===null)throw new ServiceUnavailableException();
        if(body.action==="REQUEST"){
          if(requested)conflict("REQUEST_RECORDED","A payment request was already recorded.");
          if(BigInt(body.amount)>BigInt(preview.payableMinor))reject("amountMinor","Enter an amount within the current total.");
          if((await snapshot(tx,this.ledger,tenant,line,item,hold.ttl,await clock(tx))).available===null)
            conflict("STOCK_MISMATCH","Check inventory before recording this request.");
          const instant=await clock(tx);
          if(instant>=hold.expiresAt)expired();
          requested={amountMinor:body.amount,currency:"INR",actorId:member,recordedAt:instant.toISOString()};
        }else{
          if(!this.policy.destination(tenant))throw new ServiceUnavailableException();
          allocationLineId=randomUUID();
          const outcome=await this.destination.allocate(this.holds,tx,{tenantId:tenant,branchId:hold.branchId,
            locationId:hold.locationId,variantId:hold.variantId,sourceId:hold.sourceId,quantity:hold.quantity,
            reservationId:target,expectedVersion:hold.version,allocationLineId},"booking/"+digest);
          if("expired" in outcome)return null;
          state="CONSUMED";
        }
      }
      const recordedAt=action==="REQUEST"?requested!.recordedAt:(await clock(tx)).toISOString();
      const receipt={id:target,version,action,state,recordedAt,request:requested,allocationLineId};
      await tx.query("UPDATE social_bookings SET version=$3 WHERE tenant_id=$1 AND id=$2",[tenant,target,version]);
      const event=await bookingEvent(tx,tenant,row.branch_id,target,row.source_event_id,correlation,version,action);
      await tx.query(`INSERT INTO social_booking_actions(tenant_id,booking_id,version,action,actor_id,actor_user,created_at,
        event_id,request_id,key_digest,fingerprint,price_digest,amount_minor,currency,allocation_line_id,receipt)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,[tenant,target,version,action,member,user,
        recordedAt,event,correlation,digest,fingerprint,body.action==="CANCEL"?null:this.hash(tenant,"proof",body.proof),
        body.action==="REQUEST"?body.amount:null,body.action==="REQUEST"?"INR":null,allocationLineId,receipt]);
      return receipt;
    },true);
    return result??expired();
  }
}
