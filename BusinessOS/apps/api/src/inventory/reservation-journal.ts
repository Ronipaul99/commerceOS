import { randomUUID } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import type { Sql } from "../owner-auth/types.js";
import { mac, uuid } from "../owner-auth/crypto.js";
import { requireMatchingFingerprint } from "../http/contract.js";
import { apiTelemetry } from "../observability.js";
import type { Ledger } from "./ledger.js";
import type { Owner, StockItem } from "./model.js";
import { balances } from "./queries.js";
import type { Line, Row } from "./reservation-model.js";
import { fields, view } from "./reservation-model.js";
import { conflict } from "../catalog-products/model.js";

export async function snapshot(tx: Sql, ledger: Ledger, tenant: string, line: Line, item: StockItem, ttlSeconds: number, at: Date) {
  const { branchId,locationId,branchLabel,locationLabel,sourceId } = line;
  const position = await balances(tx,tenant,item,ledger.unit(tenant,item),at);
  const {variantId,sku,unit,scale,onHand,reserved,allocated,available,status} = position.at(branchId,locationId);
  return {sourceId,branchId,locationId,variantId,branchLabel,locationLabel,sku,unit,scale,
    onHand,reserved,allocated,available,status,checkedAt:at.toISOString(),ttlSeconds};
}
type Receipt = { reservation: ReturnType<typeof view>; availability: Awaited<ReturnType<typeof snapshot>> };
type Reason = "CREATED" | "CANCELLED" | "PAYMENT_FAILED" | "TTL_EXPIRED" | "CONVERTED";
const actions = { ACTIVE:"STOCK_RESERVED", RELEASED:"HOLD_RELEASED", CONSUMED:"HOLD_CONSUMED", EXPIRED:"HOLD_EXPIRED" } as const;
const events = { ACTIVE:"inventory.reserved", RELEASED:"inventory.released", CONSUMED:"inventory.reservation_consumed",
  EXPIRED:"inventory.reservation_expired" };

export class ReservationJournal {
  constructor(private readonly ledger: Ledger, private readonly tx: Sql, private readonly tenant: string) {}

  command(key: string, body: unknown, actor?: Owner, purpose = "reservation-key") {
    const { policy } = this.ledger;
    return { actor, digest: mac(policy.key,purpose,this.tenant,key).toString("hex"),
      fingerprint: mac(policy.key,"reservation-intent",this.tenant,actor?.membershipId ?? "SYSTEM",
        actor?.userId ?? "SYSTEM",JSON.stringify(body)).toString("hex") };
  }

  async replay(command: ReturnType<ReservationJournal["command"]>) {
    const prior = (await this.tx.query<{fingerprint: string; receipt: Receipt}>(
      "SELECT fingerprint,receipt FROM reservation_commands WHERE tenant_id=$1 AND key_digest=$2",
      [this.tenant,command.digest])).rows[0];
    if (!prior) return;
    requireMatchingFingerprint(prior.fingerprint,command.fingerprint);
    apiTelemetry.signal("inventory.replay","ok");
    return prior.receipt;
  }

  async terminal(row: Row, at: Date, reason: Exclude<Reason,"CREATED">, allocation?: string) {
    const state = reason==="TTL_EXPIRED" ? "EXPIRED" : reason==="CONVERTED" ? "CONSUMED" : "RELEASED";
    const result = await this.tx.query<Row>(`UPDATE reservations SET state=$3,version=2,terminal_at=$4,
      updated_at=$4,terminal_reason=$5,allocation_line_id=$6 WHERE tenant_id=$1 AND id=$2
      AND state='ACTIVE' AND version=1 AND ((expires_at<=$4)=($3='EXPIRED')) RETURNING `+fields,
    [this.tenant,row.id,state,at,reason,allocation]);
    if (!result.rows[0]) conflict("RESERVATION_STATE_CHANGED","Refresh the hold and check its current status.");
    return result.rows[0];
  }

  async expire(row: Row, at: Date) {
    const command = this.command("expire:"+row.id+":"+row.expiresAt.toISOString(),["EXPIRED",row.id,1],undefined,"expiry-key");
    const expired = await this.terminal(row,at,"TTL_EXPIRED");
    await this.append(expired,at,"TTL_EXPIRED",command,randomUUID());
  }

  async append(row: Row, at: Date, reason: Reason, command: ReturnType<ReservationJournal["command"]>,
    request: string, availability?: Receipt["availability"]) {
    const { tenant, tx, ledger } = this;
    const { actor,digest,fingerprint } = command;
    const requestId = uuid.test(request) ? request : randomUUID();
    const event = randomUUID();
    const { id,branchId,locationId,variantId,state,version,unit,quantity,sourceId } = row;
    const reservation = view(row,at);
    await tx.query(`INSERT INTO reservation_commands(tenant_id,reservation_id,request_id,event_id,actor_kind,
      membership_id,user_id,operation,version,key_digest,fingerprint,committed_at,receipt)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [tenant,id,requestId,event,actor?"MEMBER":"SYSTEM",actor?.membershipId,actor?.userId,state,version,digest,
      fingerprint,at,{reservation,availability}]);
    await ledger.audit.append(tx,{tenantId:tenant,branchId,resourceId:id,requestId,sourceVersion:version,
      action:actions[state],reason,actor:actor ? {kind:"MEMBER",memberId:actor.membershipId,userId:actor.userId} : {kind:"SYSTEM"},
      changes:[{field:"holdState",before:version===1?null:"ACTIVE",after:state},
        {field:"version",before:version===1?null:1,after:version},
        {field:"quantity",before:null,after:quantity},{field:"unit",before:null,after:unit},
        {field:"deadline",before:null,after:reservation.expiresAt},{field:"reservationSource",before:null,after:sourceId}]},true);
    const outbox = await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,
      aggregate_type,aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
      VALUES($1,$2,$3,$4,1,'INVENTORY_RESERVATION',$5,$6,$7,$5,$8,'reservation-verification') RETURNING event_id`,
    [event,tenant,branchId,events[state],id,version,requestId,
      {reservationId:id,variantId,locationId,state,quantity,unit,expiresAt:reservation.expiresAt}]);
    if (!outbox.rows.length) throw new ServiceUnavailableException();
    return reservation;
  }
}
