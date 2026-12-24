import type { RequestContext } from "@businessos/execution-context";
import type { Sql } from "../owner-auth/types.js";
import { conflict, identifier, reject } from "../catalog-products/model.js";
import { invalid } from "../http/contract.js";
import { closed } from "./reservation-model.js";
import { amount, decimal, scaled } from "./model.js";

export const states=["REQUESTED","APPROVED","PICKED","IN_TRANSIT","RECEIVED","EXCEPTION","CANCELLED"] as const;
export const events={REQUEST:"requested",APPROVE:"approved",PICK:"picked",DISPATCH:"dispatched",CANCEL:"cancelled",
  RECEIVE:"received",EXCEPTION:"exception",RESOLVE:"resolved"} as const;
import type { Action,Route } from "./transfer-policy.js";
export type { Action,Route,TransferPolicy } from "./transfer-policy.js";
export type State=typeof states[number];
export const transitions:Record<State,Action[]>={
  REQUESTED:["APPROVE","CANCEL"],APPROVED:["PICK","CANCEL"],PICKED:["DISPATCH","CANCEL"],
  IN_TRANSIT:["RECEIVE","EXCEPTION"],EXCEPTION:["RECEIVE","EXCEPTION","RESOLVE"],RECEIVED:[],CANCELLED:[]
};
export type Auth=RequestContext["auth"];
export type Context={tx:Sql;tenant:string;member:string;user:string;owner:boolean;elevated:boolean;auth:Auth};
export type Access={route:Route;actions:Action[];stock:boolean};
export type Header={id:string;line_count:number;state:State;version:number;route_id:string;source_branch_id:string;source_location_id:string;
  destination_branch_id:string;destination_location_id:string;policy_version:number;requester_user:string;updated_at:Date;
  dispatched_at:Date|null;partial:boolean;dispatcher:string|null;approver:string|null;reported:boolean};
export type Line={id:string;variant_id:string;unit:string;sku_snapshot:string;scale:number;one_piece:boolean;
  requested:string;dispatched:string;accepted:string;damaged:string;missing:boolean};
export type Entry={line:Line;kind:"OUT"|"DAMAGED"|"ACCEPTED"|"MISSING";quantity:string};
export const id=(v:unknown,name="id")=>identifier(v,name,true);
export const stale=()=>conflict("TRANSFER_STATE_CHANGED","Transfer changed. Refresh before continuing.");
export const outstanding=(l:Line)=>scaled(l.dispatched)-scaled(l.accepted)-scaled(l.damaged);
export function quantity(value:unknown,scale:number) {
  return value==="0"?0n:amount(value,scale);
}
export function inputs(raw:unknown,fields:string[],key:string,max=25) {
  if(!Array.isArray(raw)||!raw.length||raw.length>max) invalid("lines");
  const seen=new Set<string>();
  return raw.map(item=>{
    const input=closed(item,[key,...fields]);
    const ref=id(input[key],key);
    if(seen.has(ref)) invalid("lines");
    seen.add(ref);
    return {ref,input};
  });
}
export function plan(action:Action,h:Header,lines:Line[],data:Record<string,unknown>) {
  if(!transitions[h.state].includes(action)||data.expectedVersion!==h.version) stale();
  const entries:Entry[]=[];
  let state:State=h.state;
  const reason=data.reason;
  let delivery:string|null=null;
  switch(action){
    case "APPROVE":state="APPROVED";break;
    case "PICK":state="PICKED";break;
    case "CANCEL":
      if(!["REQUEST_WITHDRAWN","DECLINED","PICK_ERROR"].includes(String(reason)) || typeof reason!=="string" ||
        data.returnedToShelf!==(h.state==="PICKED") || reason==="DECLINED"&&h.state!=="REQUESTED" ||
        reason==="PICK_ERROR"&&h.state!=="PICKED") invalid("reason");
      state="CANCELLED";break;
    case "DISPATCH":
      state="IN_TRANSIT";
      for(const line of lines) entries.push({line,kind:"OUT",quantity:decimal(scaled(line.requested))});
      break;
    case "RESOLVE":
      if(lines.some(l=>outstanding(l)!==0n)) stale();
      if(reason!==(lines.some(l=>scaled(l.damaged)>0n)?"DAMAGE_SEGREGATED":"MISSING_RECOVERED")) invalid("reason");
      state="RECEIVED";break;
    case "EXCEPTION":
    case "RECEIVE":{
      const receipt=action==="RECEIVE";
      if(receipt){
        if(typeof data.deliveryRef!=="string"||!/^[A-Za-z0-9-]{1,48}$/.test(data.deliveryRef)) invalid("deliveryRef");
        delivery=data.deliveryRef.toUpperCase();
      }
      let remaining=lines.reduce((sum,l)=>sum+outstanding(l),0n);
      for(const {ref,input} of inputs(data.lines,receipt?["accepted","damaged"]:["quantity"],"lineId")){
        const line=lines.find(l=>l.id===ref);
        if(!line) invalid("lineId");
        const accepted=receipt?quantity(input.accepted,line.scale):0n;
        const other=receipt?quantity(input.damaged,line.scale):amount(input.quantity,line.scale);
        if(accepted+other===0n) reject("quantity","Enter the actual quantity received.");
        if(accepted+other>outstanding(line)) conflict("EXCESS_RECEIPT","Quantity exceeds stock still in transit.");
        if(!receipt && line.missing) stale();
        remaining-=accepted+other;
        if(accepted) entries.push({line,kind:"ACCEPTED",quantity:decimal(accepted)});
        if(other) entries.push({line,kind:receipt?"DAMAGED":"MISSING",quantity:decimal(other)});
      }
      const damage=entries.some(e=>e.kind==="DAMAGED");
      if(reason!==(!receipt?"MISSING":damage?"DAMAGED":remaining?"PARTIAL_DELIVERY":"COMPLETE")) invalid("reason");
      state=!receipt||damage||h.state==="EXCEPTION"?"EXCEPTION":remaining?"IN_TRANSIT":"RECEIVED";
      break;
    }
    default:stale();
  }
  return {state,entries,delivery};
}
