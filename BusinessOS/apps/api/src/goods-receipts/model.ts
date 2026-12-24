import { invalid } from "../http/contract.js";
import { id } from "../purchase-orders/model.js";
import { amount,decimal,scaled } from "../inventory/model.js";
import { reject } from "../catalog-products/model.js";

export type ReceiptPolicy=(tenant:string,member:string,action:"read"|"write")=>boolean;
export type Progress="OPEN"|"PARTIALLY_RECEIVED"|"RECEIVED"|"CLOSED";
export type Order={orderId:string;number:string;supplierName:string;branchName:string;expectedDate:string;
  progress:Progress;poVersion:number;receiptSequence:number;currency:string;exponent:number};
export type OutputLine={id:string;variantId:string;received:string;accepted:string;rejected:string;damaged:string;
  openAfter:string;movementId:string|null;inspectionSourceIds:string[]};
export type Result={id:string;number:string;orderId:string;orderNumber:string;branchName:string;supplierName:string;
  postedAt:string;progressAtPost:Progress;hasDiscrepancy:boolean;poVersion:number;receiptSequence:number;
  locationId:string;lines:OutputLine[]};

export function closed(value:unknown,fields:string[]) {
  if (!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).some(k=>!fields.includes(k))) invalid("body");
  return value as Record<string,unknown>;
}
export function note(value:unknown,key:string,max=80,required=false) {
  if (value===undefined && !required) return "";
  if (typeof value!=="string" || !value.trim() || value.length>max || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|:\/\/|www\./iu.test(value))
    reject(key,"Check the reference or inspection note.");
  return value.trim().normalize("NFC");
}
export const normalized=(value:string)=>value.normalize("NFKC").replace(/\s+/gu," ").trim().toUpperCase();
export function parseReceipt(value:unknown) {
  const body=closed(value,["orderId","locationId","deliveryReference","invoiceReference","lines"]);
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length>50) invalid("lines");
  const lines=body.lines.map(raw=>{
    const line=closed(raw,["variantId","received","accepted","damaged","rejected","inspectionNote","lotReference"]);
    const quantity=(key:string)=>line[key]==="0"?"0":decimal(amount(line[key],8));
    const received=decimal(amount(line.received,8)),accepted=quantity("accepted"),damaged=quantity("damaged"),rejected=quantity("rejected");
    if (scaled(received)!==scaled(accepted)+scaled(damaged)+scaled(rejected))
      reject("quantities","Accepted, damaged and other rejected quantities must add up to received.");
    const precision=Math.max(...[line.received,line.accepted,line.damaged,line.rejected].map(v=>String(v).split(".")[1]?.length??0));
    return {variantId:id(line.variantId),received,accepted,damaged,rejected,precision,
      lotReference:note(line.lotReference,"lot reference"),
      inspectionNote:note(line.inspectionNote,"inspection note",500,damaged!=="0" || rejected!=="0")};
  }).sort((x,y)=>x.variantId.localeCompare(y.variantId));
  if (new Set(lines.map(l=>l.variantId)).size!==lines.length) invalid("duplicate variant");
  return {orderId:id(body.orderId),locationId:id(body.locationId),deliveryReference:note(body.deliveryReference,"delivery reference",80,true),
    invoiceReference:note(body.invoiceReference,"invoice reference"),lines};
}
export const tag=(order:Order)=>'"'+order.poVersion+"-"+order.receiptSequence+'"';
