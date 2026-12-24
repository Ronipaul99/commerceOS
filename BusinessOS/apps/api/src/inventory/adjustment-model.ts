import { ServiceUnavailableException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import type { Owner,Position } from "./position.js";
import { conflict,identifier,reject } from "../catalog-products/model.js";
import { invalid } from "../http/contract.js";
import { closed } from "./reservation-model.js";
import { amount,decimal,scaled } from "./model.js";
import type { Sql } from "../owner-auth/types.js";

export type Auth = RequestContext["auth"];
export type Actor = Owner & {owner:boolean; elevated:boolean; auth:Auth};
export const kinds = ["QUARANTINE","DAMAGED_INBOUND","WRITE_OFF","CORRECTION"] as const;
export type Kind = typeof kinds[number];
export type Reason = "DAMAGED"|"DEFECTIVE"|"ENTRY_ERROR"|"UNUSABLE";
export type Decision = "approve"|"reject"|"cancel";
export type State = "PENDING"|"POSTED"|"REJECTED"|"CANCELLED";
import type { Binding } from "./adjustment-policy.js";
export type { Binding,AdjustmentFixture } from "./adjustment-policy.js";
export type Row = {
  id:string; maker_user_id:string; maker_membership_id:string; branch_id:string; location_id:string; variant_id:string;
  status:State; kind:Kind; quantity:string; unit:string; scale:number; reference:string; version:number;
  source_type:string; source_ref:string; reason_code:Reason; requires_review:boolean;
  submitted_at:Date; resolved_at:Date|null; original_movement_id:string|null; original_adjustment_id:string|null;
  quarantine_id:string|null; decision_reason:string|null; policy_version:number;
};
export type Source = {
  id:string;type:"INSPECTED_LINE"|"QUARANTINE"|"MOVEMENT"|"DISPOSITION";reference:string;quantity:string;
  unit:string;reasonCode:Reason;version:number;
};
export type Effect = { sellableDelta:string; quarantineDelta:string; restrictionDelta:string };
export type Original = {id:string;stock_movement_id:string|null;quarantine_id:string; signed_sellable:string;signed_quarantine:string};
export type Session = {tx:Sql;actor:Actor;tenant:string};
export const scopeOf=(row:Row)=>({branchId:row.branch_id,locationId:row.location_id,variantId:row.variant_id});
export const scopeValues=(tenant:string,p:Position)=>[tenant,p.branchId,p.locationId,p.variantId];
export const grants=(p:Binding,id:string)=>p.grants[id]??[];
export function stale():never {return conflict("STOCK_CHANGED","Stock or review details changed. Refresh and review again.");}
export function mismatch():never {return conflict("STOCK_MISMATCH","Stock needs review. Contact the workspace owner.");}
export function integer(value:unknown,key:string,min=1){
  if(typeof value!=="number" || !Number.isSafeInteger(value) || value<min || value>2147483647) invalid(key);
  return value;
}
export function threshold(p:Binding,scale:number){
  try{return amount(p.reviewFrom,scale);} catch {throw new ServiceUnavailableException();}
}
export function parseRequest(body:unknown){
  const raw=body as Record<string,unknown>;
  const kind=raw?.kind as Kind;
  if(!kinds.includes(kind)) invalid("kind");
  const extra={QUARANTINE:["reference","quantity"],DAMAGED_INBOUND:["inspectedLineId"],
    WRITE_OFF:["quarantineId","intent"],CORRECTION:["sourceType","sourceId"]};
  closed(body,["kind","reasonCode","branchId","locationId","variantId","expectedStockVersion",
    "expectedQuarantineVersion","policyVersion","replacesId",...extra[kind]]);
  const base={branchId:identifier(raw.branchId,"branchId",true),locationId:identifier(raw.locationId,"locationId",true),
    variantId:identifier(raw.variantId,"variantId",true),kind,reason:raw.reasonCode as Reason,
    h:integer(raw.expectedStockVersion,"expectedStockVersion",0),q:integer(raw.expectedQuarantineVersion,"expectedQuarantineVersion",0),
    policy:integer(raw.policyVersion,"policyVersion"),replaces:raw.replacesId===undefined?undefined:identifier(raw.replacesId,"replacesId",true)};
  if(kind==="WRITE_OFF"){
    if(raw.reasonCode!=="UNUSABLE" || !["CONFIRM_WRITE_OFF","REQUEST_REVIEW"].includes(String(raw.intent))
      || typeof raw.intent!=="string") invalid("intent");
    return {...base,type:"QUARANTINE",source:identifier(raw.quarantineId,"quarantineId",true),direct:raw.intent==="CONFIRM_WRITE_OFF"};
  }
  if(kind==="CORRECTION"){
    if(raw.reasonCode!=="ENTRY_ERROR" || (raw.sourceType!=="MOVEMENT" && raw.sourceType!=="DISPOSITION")) invalid("sourceType");
    return {...base,type:raw.sourceType,source:identifier(raw.sourceId,"sourceId",true),direct:false};
  }
  if(raw.reasonCode!=="DAMAGED" && raw.reasonCode!=="DEFECTIVE") invalid("reasonCode");
  if(kind==="DAMAGED_INBOUND") return {...base,type:"INSPECTED_LINE",source:identifier(raw.inspectedLineId,"inspectedLineId",true),direct:false};
  if(typeof raw.reference!=="string" || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,63}$/.test(raw.reference.trim())
    || /^ADJ\//i.test(raw.reference.trim())) invalid("reference");
  if(typeof raw.quantity!=="string") invalid("quantity");
  const quantity=decimal(amount(raw.quantity,8));
  return {...base,type:"INCIDENT",source:raw.reference.trim().toUpperCase(),quantity,precision:(raw.quantity.split(".")[1]??"").length,direct:false};
}
export function effects(kind:Kind,value:string,original?:Original,manual?:string): Effect {
  const x=scaled(value);
  if(kind==="CORRECTION" && !original && !manual) return mismatch();
  return {
    sellableDelta:decimal(kind==="QUARANTINE"?-x:kind==="CORRECTION"?-scaled(original?.signed_sellable??manual!):0n),
    quarantineDelta:decimal(kind==="WRITE_OFF"?-x:kind==="CORRECTION"?-scaled(original?.signed_quarantine??"0"):x),
    restrictionDelta:decimal(kind==="QUARANTINE"?-x:0n),
  };
}
export function checkSize(quantity:string,scale:number,piece:boolean){
  const x=amount(quantity,scale);
  if(piece && x!==100000000n) reject("quantity","One-piece stock requires one whole unit.");
  return x;
}
