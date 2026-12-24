import { randomUUID } from "node:crypto";
import type { Sql } from "../owner-auth/types.js";
import { conflict } from "../catalog-products/model.js";
import { apiTelemetry } from "../observability.js";
import type { Ledger } from "./ledger.js";
import type { Position, StockItem } from "./model.js";
import { amount,decimal,scaled } from "./model.js";
import { balances } from "./queries.js";

export type State="OK"|"LOW"|"OPEN"|"INVESTIGATING";
type Snapshot=ReturnType<Awaited<ReturnType<typeof balances>>["inspect"]>;
export type Monitor={id:string;threshold:string|null;state:State;version:number;unit:string;scale:number;snapshot:Snapshot;checked_at:Date};
export type Action="SET"|"CLEAR"|"ACKNOWLEDGE"|"RECHECK";
type Command={action:Action;threshold:unknown;expected:number;member:string;user:string;request:string;digest:string;fingerprint:string};
export const quarantine=(state?:State)=>state==="OPEN"||state==="INVESTIGATING";
export function threshold(value:unknown,scale:number){
  if(value===null||value==="0")return value;
  return decimal(amount(value,scale));
}
export function classify(available:string|null,point:string|null):State{
  if(available===null)return "OPEN";
  return point!==null&&scaled(available)<=scaled(point)?"LOW":"OK";
}

export async function observe(ledger:Ledger,tx:Sql,tenant:string,p:Position,item:StockItem,at:Date,command?:Command){
  const unit=ledger.unit(tenant,item);
  const args=[tenant,p.locationId,p.variantId];
  const old=(await tx.query<Monitor>("SELECT * FROM stock_monitors WHERE tenant_id=$1 AND location_id=$2 AND variant_id=$3 FOR UPDATE",args)).rows[0];
  if(command&&command.expected!==(old?.version??0)) conflict("STOCK_CHANGED","Monitor changed. Refresh and review this position.");
  const result=await balances(tx,tenant,item,unit,at);
  const snapshot=result.inspect(p.branchId,p.locationId);
  if(old&&(old.unit!==unit.unit||old.scale!==unit.scale)) conflict("STOCK_MISMATCH","Check the configured stock unit.");
  const blocked=quarantine(old?.state);
  const setting=command?.action==="SET"||command?.action==="CLEAR";
  if(command){
    if(setting&&(blocked||!result.valid||!item.active)) conflict("STOCK_MISMATCH","Review this stock before changing its threshold.");
    if(!setting&&(!blocked||command.action==="ACKNOWLEDGE"&&old?.state!=="OPEN"))
      conflict("STOCK_CHANGED","Review the current investigation.");
  }
  const point=setting?threshold(command.threshold,unit.scale):old?.threshold==null?null:decimal(scaled(old.threshold));
  // Replay can fail for another location. Never attribute that location's variance to this one.
  if(!command&&snapshot.reason==="SKU_REVIEW"&&!blocked)return;
  let state=classify(snapshot.available,point);
  if(blocked){
    if(command?.action==="ACKNOWLEDGE")state="INVESTIGATING";
    else if(command?.action!=="RECHECK"||snapshot.reason)state=old!.state;
    if(quarantine(state)){
      snapshot.available=null;
      snapshot.reason??="RECHECK_REQUIRED";
    }
  }
  if(!command&&!old&&state==="OK")return;
  if(!command&&old?.state===state){
    await tx.query("UPDATE stock_monitors SET snapshot=$3,checked_at=$4 WHERE tenant_id=$1 AND id=$2",[tenant,old.id,snapshot,at]);
    return;
  }
  const version=(old?.version??0)+1,id=old?.id??randomUUID(),event=randomUUID();
  const action=command?.action??(state==="OPEN"?"DRIFT":state==="LOW"?"LOW":"NORMAL");
  const request=command?.request??randomUUID();
  const receipt={variantId:item.id,version,state,checkedAt:at.toISOString(),threshold:point,reason:snapshot.reason};
  await tx.query(`INSERT INTO stock_monitors(tenant_id,location_id,variant_id,id,branch_id,unit,scale,threshold,state,version,snapshot,checked_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT(tenant_id,location_id,variant_id) DO UPDATE SET threshold=excluded.threshold,state=excluded.state,
    version=excluded.version,snapshot=excluded.snapshot,checked_at=excluded.checked_at`,
  [...args,id,p.branchId,unit.unit,unit.scale,point,state,version,snapshot,at]);
  await tx.query(`INSERT INTO stock_monitor_facts(tenant_id,monitor_id,version,event_id,request_id,actor_id,actor_user,
    key_digest,fingerprint,action,receipt,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
  [tenant,id,version,event,request,command?.member,command?.user,command?.digest,command?.fingerprint,action,receipt,at]);
  await ledger.audit.append(tx,{tenantId:tenant,branchId:p.branchId,resourceId:id,requestId:request,sourceVersion:version,
    action:`MONITOR_${action}`,reason:version===1?"CREATED":"UPDATED",
    actor:command?{kind:"MEMBER",memberId:command.member,userId:command.user}:{kind:"SYSTEM"},
    changes:[{field:"version",before:old?.version??null,after:version}]},true);
  await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,aggregate_id,
    aggregate_version,correlation_id,causation_id,payload,consumer) VALUES($1,$2,$3,$4,1,'STOCK_MONITOR',$5,$6,$7,$5,$8,'monitor-verification')`,
  [event,tenant,p.branchId,"inventory.monitor_"+action.toLowerCase(),id,version,request,{monitorId:id,state,action}]);
  if(state==="LOW"&&old?.state!=="LOW")apiTelemetry.signal("inventory.low","ok");
  if(action==="DRIFT")apiTelemetry.signal("inventory.drift","error");
  if(command&&!setting)apiTelemetry.signal("inventory.investigation","ok");
  return receipt;
}
