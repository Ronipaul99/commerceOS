import { randomUUID } from "node:crypto";
import { conflict } from "../catalog-products/model.js";
import { mac,uuid } from "../owner-auth/crypto.js";
import { requireMatchingFingerprint } from "../http/contract.js";
import { decimal,scaled } from "./model.js";
import type { Ledger } from "./ledger.js";
import type { Row,Session,Binding } from "./adjustment-model.js";
import { mismatch,scopeOf,scopeValues } from "./adjustment-model.js";
import { effect } from "./adjustment-sources.js";

type Action="SUBMIT"|"DIRECT"|"APPROVE"|"REJECT"|"CANCEL";
type Command={digest:string;fingerprint:string;requestId:string};
type Reason=Row["reason_code"]|"WITHDRAWN"|"INVALID_SOURCE"|"REPORT_ERROR";
const actions={SUBMIT:"ADJUSTMENT_REQUESTED",DIRECT:"ADJUSTMENT_POSTED",APPROVE:"ADJUSTMENT_APPROVED",
  REJECT:"ADJUSTMENT_REJECTED",CANCEL:"ADJUSTMENT_CANCELLED"} as const;
const events={PENDING:"inventory.adjustment_requested",POSTED:"inventory.adjustment_posted",
  REJECTED:"inventory.adjustment_rejected",CANCELLED:"inventory.adjustment_cancelled"};

export async function intent(ctx:Session,ledger:Ledger,key:string,request:string,body:unknown){
  const {tx,tenant,actor}=ctx;
  const digest=mac(ledger.policy.key,"adjustment-key",tenant,key).toString("hex");
  const fingerprint=mac(ledger.policy.key,"adjustment-intent",tenant,actor.membershipId,actor.userId,JSON.stringify(body)).toString("hex");
  const prior=(await tx.query<{receipt:object;fingerprint:string}>(
    "SELECT receipt,fingerprint FROM adjustment_commands WHERE tenant_id=$1 AND key_digest=$2",[tenant,digest])).rows[0];
  if(prior) requireMatchingFingerprint(prior.fingerprint,fingerprint);
  return {prior:prior?.receipt,command:{digest,fingerprint,requestId:uuid.test(request)?request:randomUUID()}};
}

export async function post(ctx:Session,ledger:Ledger,row:Row,stockVersion:number,sequence:number,at:Date,requestId:string){
  const {tx,tenant,actor}=ctx;
  const {original,effect:delta}=await effect(ctx,row);
  const h=scaled(delta.sellableDelta), q=scaled(delta.quarantineDelta);
  const intake=row.kind==="QUARANTINE"||row.kind==="DAMAGED_INBOUND";
  const p=scopeOf(row);
  const lot=intake?randomUUID():original?.quarantine_id??row.quarantine_id;
  if(intake){
    await tx.query(`INSERT INTO quarantine_lots(tenant_id,branch_id,location_id,variant_id,id,intake_adjustment_id,condition,unit,scale,received_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[...scopeValues(tenant,p),lot,row.id,row.reason_code,row.unit,row.scale,at]);
  }
  let movementId:string|undefined;
  if(h!==0n){
    const reversesId=original?.stock_movement_id??row.original_movement_id??undefined;
    const result=await ledger.post(tx,actor,{...p,expectedVersion:stockVersion,reference:"ADJ/"+row.id.toUpperCase(),
      operation:reversesId?"ADJUSTMENT":"ISSUE",reversesId,quantity:decimal(scaled(row.quantity))},
    "adjustment/"+row.id,requestId,undefined,{id:row.id,quarantineDebit:q<0n?-q:0n,at});
    if(scaled(result.signedQuantity)!==h) return mismatch();
    movementId=result.id;
  }
  const id=randomUUID();
  await tx.query(`INSERT INTO adjustment_entries(tenant_id,branch_id,location_id,variant_id,id,adjustment_id,
    stock_movement_id,quarantine_id,reverses_entry_id,disposition,unit,scale,signed_sellable,signed_quarantine,
    posted_at,occurred_at,position_sequence) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15,$16)`,
  [...scopeValues(tenant,p),id,row.id,movementId,lot,original?.id,row.kind,row.unit,row.scale,
    delta.sellableDelta,delta.quarantineDelta,at,sequence+1]);
  return id;
}

export async function evidence(ctx:Session,ledger:Ledger,p:Binding,row:Row,action:Action,reason:Reason,
  at:Date,cmd:Command,entryId:string|null,maximum?:string|null){
  const {tx,tenant,actor}=ctx;
  const {status,id,version,branch_id:branchId}=row;
  const {requestId,digest,fingerprint}=cmd;
  const receipt={requestId:id,status,version,recordedAt:at.toISOString(),entryId};
  const event=randomUUID();
  await tx.query(`INSERT INTO adjustment_commands(tenant_id,adjustment_id,request_id,event_id,actor_membership_id,
    actor_user_id,action,decision_reason,key_digest,fingerprint,resulting_version,committed_at,receipt,policy_version,maximum,unit)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
  [tenant,id,requestId,event,actor.membershipId,actor.userId,action,reason,digest,fingerprint,version,at,receipt,p.version,maximum,row.unit]);
  await ledger.audit.append(tx,{tenantId:tenant,branchId,resourceId:id,sourceVersion:version,requestId,
    action:actions[action],reason,actor:{kind:"MEMBER",memberId:actor.membershipId,userId:actor.userId},
    changes:[{field:"status",before:version===1?null:"PENDING",after:status},
      {field:"version",before:version===1?null:1,after:version},
      {field:"quantity",before:null,after:decimal(scaled(row.quantity))},{field:"unit",before:null,after:row.unit}]},true);
  const result=await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,
    aggregate_type,aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
    VALUES($1,$2,$3,$4,1,'INVENTORY_ADJUSTMENT',$5,$6,$7,$5,$8,'adjustment-verification') RETURNING event_id`,
  [event,tenant,branchId,events[status],id,version,requestId,{requestId:id,kind:row.kind,status,...scopeOf(row),entryId}]);
  if(!result.rows.length) conflict("STOCK_MISMATCH","Review stock history.");
  return receipt;
}
