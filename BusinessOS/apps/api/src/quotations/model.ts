import {invalid} from "../http/contract.js";
import {id,record} from "../customers/model.js";
import {conflict,reject} from "../catalog-products/model.js";

export type Policy=(tenant:string,member:string,branch:string)=>boolean;
export type Action="CREATE"|"REVISE"|"ACCEPT"|"CONVERT";
export type Terms={validUntil:string;depositMinor:string|null;lines:{variantId:string;quantity:string}[]};
export const changed=(message:string):never=>conflict("QUOTATION_CONFLICT",message);

export function terms(value:unknown,create:boolean):Terms & {branchId?:string;customerId?:string}{
  const r=record(value,["validUntil","depositMinor","lines",...create?["branchId","customerId"]:[]]);
  const {validUntil,depositMinor,lines}=r;
  if(typeof validUntil!=="string" || !/^[1-9]\d{3}-/.test(validUntil) || !Number.isFinite(Date.parse(validUntil)) ||
      new Date(validUntil).toISOString()!==validUntil) invalid("validUntil");
  if(depositMinor!==null && (typeof depositMinor!=="string" || !/^[1-9]\d{0,18}$/.test(depositMinor)))invalid("depositMinor");
  if(!Array.isArray(lines)||!lines.length||lines.length>50)invalid("lines");
  const seen=new Set<string>();
  return {...create?{branchId:id(r.branchId),customerId:id(r.customerId)}:{},validUntil,depositMinor,lines:lines.map(entry=>{
    const line=record(entry,["variantId","quantity"]),variantId=id(line.variantId),quantity=line.quantity;
    if(seen.has(variantId))reject("lines","Combine quantities for each SKU.");
    seen.add(variantId);
    if(typeof quantity!=="string" || !/^(0|[1-9]\d{0,13})(\.\d{1,6})?$/.test(quantity) || !/[1-9]/.test(quantity))invalid("quantity");
    return {variantId,quantity};
  })};
}
export function confirm(input:unknown){
  if(record(input,["confirmed"]).confirmed!==true)invalid("confirmed");
  return {confirmed:true};
}
