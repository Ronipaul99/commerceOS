import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { invalid } from "../http/contract.js";
import { amount, decimal, scaled } from "../inventory/model.js";
import { uuid } from "../owner-auth/crypto.js";
import type { InventoryFixture } from "../inventory/model.js";

export type PurchasePolicy = {
  unitFor: InventoryFixture["unitFor"];
  authorize: (tenant:string, member:string) => {
    version:number; canApprove:boolean; reviewFromMinor:string|null;
  } | undefined;
};
export type Action = "CREATE"|"REVISE"|"APPROVE"|"CLOSE"|"CANCEL";
export type Status = "DRAFT"|"APPROVED"|"PARTIALLY_CLOSED"|"CLOSED"|"CANCELLED";
export type Product = {id:string;sku:string;label:string;onePiece:boolean;unit:string;scale:number};
export type Line = Omit<Product,"id"|"onePiece"> & {
  variantId:string; quantity:string; cancelled:string; unitCostMinor:string; taxMinor:string; taxNote:string; totalMinor:string;
};
export type Terms = {
  supplierName:string; supplierCode:string; supplierVersion:number; paymentTerms:string; branchName:string;
  shipping:string; shippingMinor:string; expectedDate:string; totalMinor:string;
  pricingVersion:number; currency:string; exponent:number; policyVersion:number; reviewFromMinor:string|null;
};
export function conflict(message:string):never {
  throw new ConflictException({code:"PO_STATE_CHANGED",message});
}
export function reject(field:string):never {
  throw new UnprocessableEntityException({code:"VALIDATION_FAILED",message:"Check the purchase order.",details:{field}});
}
export function record(value:unknown,keys:string[]) {
  if (!value || typeof value!=="object" || Array.isArray(value) ||
    Object.keys(value).some(key=>!keys.includes(key)) || keys.some(key=>!Object.hasOwn(value,key))) invalid("body");
  return value as Record<string,unknown>;
}
export function id(value:unknown) {
  if (typeof value!=="string" || !uuid.test(value)) invalid("id");
  return value;
}
export function text(value:unknown,field:string,max=240,required=true) {
  if (typeof value!=="string" || value.length>max || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) ||
    (required && !value.trim())) reject(field);
  return value.trim();
}
export function minor(value:unknown,field:string) {
  if (typeof value!=="string" || !/^(0|[1-9]\d{0,17})$/.test(value)) reject(field);
  return value;
}
export function extended(quantity:bigint,unit:bigint) {
  const raw=quantity*unit, integral=raw/100000000n, rest=raw%100000000n;
  return integral+(rest>50000000n || rest===50000000n && integral%2n===1n ? 1n : 0n);
}
export function draft(value:unknown,revision:boolean,planned=false) {
  const body=record(value,["branchId","supplierId","supplierVersion","policyVersion","pricingVersion","shipping",
    "shippingMinor","expectedDate","lines",...(planned && value && typeof value==="object" && Object.hasOwn(value,"cartons")?["cartons"]:[]),...(revision?["reason"]:[])]);
  const expectedDate=text(body.expectedDate,"expected date",10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedDate) || expectedDate.startsWith("0000") ||
    !Number.isFinite(Date.parse(expectedDate)) || new Date(expectedDate).toISOString().slice(0,10)!==expectedDate) reject("expected date");
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length>50) reject("lines");
  const lines=body.lines.map(input=>{
    const l=record(input,["variantId","quantity","unitCostMinor","taxMinor","taxNote"]);
    const taxMinor=minor(l.taxMinor,"quoted tax");
    return {variantId:id(l.variantId),quantity:l.quantity,unitCostMinor:minor(l.unitCostMinor,"unit cost"),
      taxMinor,taxNote:text(l.taxNote,"tax reference",120,taxMinor!=="0")};
  });
  if (new Set(lines.map(l=>l.variantId)).size!==lines.length) reject("duplicate SKU");
  return {cartons:body.cartons,branchId:id(body.branchId),supplierId:id(body.supplierId),supplierVersion:body.supplierVersion,
    pricingVersion:body.pricingVersion,policyVersion:body.policyVersion,shipping:text(body.shipping,"shipping"),
    shippingMinor:minor(body.shippingMinor,"shipping charge"),expectedDate,lines,reason:revision?text(body.reason,"reason"):""};
}
export function price(input:ReturnType<typeof draft>,products:Product[]) {
  let total=BigInt(input.shippingMinor);
  const lines=input.lines.map(l=>{
    const item=products.find(p=>p.id===l.variantId);
    if (!item) conflict("A product is no longer available. Check the selected items.");
    const qty=amount(l.quantity,item.scale);
    if (item.onePiece && qty!==100000000n) reject("one-piece quantity");
    const cost=extended(qty,BigInt(l.unitCostMinor))+BigInt(l.taxMinor);
    total+=cost;
    return {...l,quantity:decimal(qty),sku:item.sku,label:item.label,unit:item.unit,scale:item.scale,cancelled:"0",
      totalMinor:minor(String(cost),"line total")};
  });
  return {lines,totalMinor:minor(String(total),"total")};
}
export const remaining=(line:Line)=>decimal(scaled(line.quantity)-scaled(line.cancelled));
export function close(lines:Line[],value:unknown) {
  const body=record(value,["reason","all","lines"]);
  if (typeof body.all!=="boolean" || !Array.isArray(body.lines) || body.lines.length>50 ||
    body.all!==!body.lines.length) reject("close quantities");
  const changes=new Map<string,bigint>();
  for (const raw of body.lines) {
    const entry=record(raw,["variantId","quantity"]), variant=id(entry.variantId);
    const line=lines.find(l=>l.variantId===variant);
    if (!line || changes.has(variant)) reject("line");
    const qty=amount(entry.quantity,line.scale);
    if (qty>scaled(remaining(line))) reject("quantity above remaining");
    changes.set(variant,qty);
  }
  return lines.map(l=>({...l,cancelled:body.all ? l.quantity : decimal(scaled(l.cancelled)+(changes.get(l.variantId)??0n))}));
}
