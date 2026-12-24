import { randomUUID } from "node:crypto";
import { ForbiddenException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { identifier, conflict, reject } from "../catalog-products/model.js";
import { invalid } from "../http/contract.js";
import type { Sql } from "../owner-auth/types.js";
import { decimal, amount, scaled } from "./model.js";
import { ReservationAccess } from "./reservation-access.js";
import type { Auth } from "./reservation-access.js";
import type { Actor, Binding, Line, Row } from "./reservation-model.js";
import { clock, closed, fields, same } from "./reservation-model.js";
import { ReservationJournal, snapshot } from "./reservation-journal.js";

function changed() { return conflict("RESERVATION_STATE_CHANGED","Refresh the hold and check its current status."); }
function mismatch() { return conflict("STOCK_MISMATCH","Stock needs review. Contact the workspace owner."); }
function version(value: unknown) {
  if (typeof value!=="number" || !Number.isSafeInteger(value) || value<1) invalid("expectedVersion");
  return value;
}
export class Reservations extends ReservationAccess {
  hold(auth: Auth, input: unknown, key: string, request: string) {
    const body = closed(input,["sourceId","quantity"]);
    const sourceId = identifier(body.sourceId,"sourceId",true);
    if (typeof body.quantity!=="string") invalid("quantity");
    return this.scoped(auth,true,(tx,actor)=>this.place(tx,actor,
      this.line(actor.tenantId,sourceId,actor,"hold"),body.quantity,key,request));
  }

  // Called only after session authority is locked. A new entry needs its own inventory source.
  sessionHold(tx:Sql,actor:Actor,position:{branchId:string;locationId:string;variantId:string},
    eventId:string,quantity:string,request:string) {
    if (!actor.owner || !actor.elevated || !this.policy.enabled(actor.tenantId)) throw new ForbiddenException();
    const line=this.lines(actor.tenantId,actor).find(l=>same(l,position));
    if (!line) throw new NotFoundException();
    return this.place(tx,actor,{...line,sourceId:eventId},quantity,"session/"+eventId,request);
  }

  private async place(tx:Sql,actor:Actor,line:Line,value:unknown,key:string,request:string) {
      const tenant=actor.tenantId, sourceId=line.sourceId;
      const {branchId,locationId,variantId} = line;
      const item = await this.position(tx,tenant,line,true);
      const {unit,scale} = this.ledger.unit(tenant,item);
      const requested = amount(value,scale), quantity = decimal(requested);
      const journal = new ReservationJournal(this.ledger,tx,tenant);
      const command = journal.command(key,["ACTIVE",sourceId,branchId,locationId,variantId,quantity],actor);
      const prior = await journal.replay(command);
      if (prior) return prior;
      if (!this.policy.accepting(tenant)) throw new ServiceUnavailableException();
      if (requested>amount(line.limit,scale) || (item.onePiece && requested!==100000000n))
        reject("quantity","Check the allowed quantity for this line.");
      const policy = this.duration(tenant);
      const at = await clock(tx);
      const before = await snapshot(tx,this.ledger,tenant,line,item,policy.ttlSeconds,at);
      if (before.available===null) return mismatch();
      if (requested>scaled(before.available)) conflict("INSUFFICIENT_STOCK","This stock is no longer available.");
      const {rows} = await tx.query<Row>(`INSERT INTO reservations(tenant_id,id,branch_id,location_id,variant_id,
        maker_membership_id,maker_user_id,source_type,source_id,quantity,unit,scale,state,version,policy_version,
        ttl_seconds,created_at,updated_at,expires_at,next_attempt_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,'SOCIAL',$8,$9,$10,$11,'ACTIVE',1,$12,$13,$14,$14,
          $14::timestamptz+$13::integer*interval '1 second',$14::timestamptz+$13::integer*interval '1 second')
        ON CONFLICT (tenant_id,source_type,source_id) DO NOTHING RETURNING `+fields,
      [tenant,randomUUID(),branchId,locationId,variantId,actor.membershipId,actor.userId,sourceId,quantity,unit,
        scale,policy.version,policy.ttlSeconds,at]);
      if (!rows[0]) conflict("SOURCE_ALREADY_USED","Check this line's status or select a new line.");
      const availability = await snapshot(tx,this.ledger,tenant,line,item,policy.ttlSeconds,at);
      if (availability.available===null) return mismatch();
      const reservation = await journal.append(rows[0],at,"CREATED",command,request,availability);
      return {reservation,availability};
  }

  // The caller already holds the workspace and booking locks. Reuse the same
  // position-first lock order and terminal journal as direct cancellation.
  async bookingPosition(tx:Sql,tenant:string,id:string,actor:Actor) {
    if (!actor.owner || !actor.elevated || actor.tenantId!==tenant) throw new ForbiddenException();
    const initial=await this.find(tx,tenant,id,actor);
    const line=await this.existingLine(tx,tenant,initial,actor,"release");
    if (!same(initial,line)) throw new NotFoundException();
    const item=await this.position(tx,tenant,line,true);
    const row=await this.find(tx,tenant,id,actor,true);
    const at=await clock(tx);
    if(row.state==="ACTIVE" && at>=row.expiresAt){
      await new ReservationJournal(this.ledger,tx,tenant).expire(row,at);
      return null;
    }
    return {row,item,line};
  }

  cancelBooking(tx:Sql,actor:Actor,id:string,expected:number,key:string,request:string) {
    if (!actor.owner || !actor.elevated) throw new ForbiddenException();
    return this.finish(tx,actor.tenantId,id,expected,key,request,{actor,reason:"CANCELLED"});
  }

  async release(auth: Auth, target: string, input: unknown, key: string, request: string) {
    const id = identifier(target,"id",true), body = closed(input,["expectedVersion","reasonCode"]);
    if (body.reasonCode!=="CANCELLED") invalid("reasonCode");
    const expected = version(body.expectedVersion);
    const result = await this.scoped(auth,true,(tx,actor)=>
      this.finish(tx,actor.tenantId,id,expected,key,request,{actor,reason:"CANCELLED"}));
    if ("expired" in result) conflict("RESERVATION_EXPIRED","This hold has expired. Refresh availability.");
    return result;
  }

  // The source owns the transaction. Commit an expired outcome without creating a destination allocation.
  consume(tx: Sql, caller: unknown, binding: Binding, key: string) {
    identifier(binding.allocationLineId,"allocationLineId",true);
    return this.workflow(tx,caller,binding,key,"CONVERTED");
  }

  paymentFailed(tx: Sql, caller: unknown, binding: Binding, key: string) {
    if (binding.allocationLineId!==undefined) invalid("allocationLineId");
    return this.workflow(tx,caller,binding,key,"PAYMENT_FAILED");
  }

  private async workflow(tx: Sql, caller: unknown, binding: Binding, key: string, reason: "CONVERTED"|"PAYMENT_FAILED") {
    const {tenantId:tenant,reservationId:id,expectedVersion} = binding;
    if (!key || !this.policy.enabled(tenant) || !(await tx.query(
      "SELECT id FROM tenants WHERE id=$1 AND status='ACTIVE' FOR UPDATE",[tenant])).rows.length
      || !await this.policy.authorize(tx,caller,binding,reason)) throw new ForbiddenException();
    const trustedSource=reason==="CONVERTED" && this.policy.bookingGrant?.(tx,caller,binding)===true;
    return this.finish(tx,tenant,id,version(expectedVersion),key,randomUUID(),{reason,binding,trustedSource});
  }

  private async finish(tx: Sql, tenant: string, id: string, expected: number, key: string, request: string,
    intent: {actor: Actor; reason:"CANCELLED"} | {binding: Binding; trustedSource:boolean; reason:"CONVERTED"|"PAYMENT_FAILED"}) {
    const actor = "actor" in intent ? intent.actor : undefined;
    const initial = await this.find(tx,tenant,id,actor);
    const line = await this.existingLine(tx,tenant,initial,actor,"release","binding" in intent && intent.trustedSource);
    if (!same(initial,line)) throw new NotFoundException();
    const item = await this.position(tx,tenant,line,true);
    const row = await this.find(tx,tenant,id,actor,true);
    const allocation = "binding" in intent ? intent.binding.allocationLineId : undefined;
    if ("binding" in intent && (!same(row,intent.binding) || row.sourceId!==intent.binding.sourceId
      || scaled(row.quantity)!==amount(intent.binding.quantity,row.scale))) throw new ForbiddenException();
    const journal = new ReservationJournal(this.ledger,tx,tenant);
    const command = journal.command(key,[intent.reason,id,row.sourceId,row.quantity,expected,allocation],actor);
    const prior = await journal.replay(command);
    if (prior) return prior;
    if (row.state!=="ACTIVE") return changed();
    if (row.version!==expected) conflict("VERSION_CONFLICT","Refresh the hold before continuing.");
    const at = await clock(tx);
    if (at>=row.expiresAt) {
      await journal.expire(row,at);
      return {expired:true} as const;
    }
    if (allocation && !this.policy.accepting(tenant)) throw new ServiceUnavailableException();
    if (allocation && (await tx.query("SELECT id FROM reservations WHERE tenant_id=$1 AND allocation_line_id=$2",
      [tenant,allocation])).rows.length) return changed();
    if ((await snapshot(tx,this.ledger,tenant,line,item,row.ttl,at)).available===null) return mismatch();
    const next = await journal.terminal(row,at,intent.reason,allocation);
    const availability = await snapshot(tx,this.ledger,tenant,line,item,row.ttl,at);
    if (availability.available===null) return mismatch();
    const reservation = await journal.append(next,at,intent.reason,command,request,availability);
    return {reservation,availability};
  }
}
