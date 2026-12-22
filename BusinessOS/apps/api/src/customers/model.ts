import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { invalid } from "../http/contract.js";
import { uuid } from "../owner-auth/crypto.js";

export function id(value: unknown) {
  if (typeof value !== "string" || !uuid.test(value)) invalid("id");
  return value.toLowerCase();
}
export function record(value: unknown, fields: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    Object.keys(value).some(k => !fields.includes(k))) invalid("body");
  return value as Record<string, unknown>;
}
export function conflict(message: string): never {
  throw new ConflictException({code:"CUSTOMER_CONFLICT",message});
}
function reject(field: string): never {
  throw new UnprocessableEntityException({code:"VALIDATION_FAILED",message:"Check the customer "+field+".",details:{field}});
}
export function text(value: unknown, field: string, max: number, optional=false) {
  if (typeof value !== "string" || value.length>max || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) reject(field);
  const result=value.trim().normalize("NFC");
  if (!result && !optional) reject(field);
  return result;
}
function list(value: unknown, field: string, limit=6): unknown[] {
  if (!Array.isArray(value) || value.length>limit) reject(field);
  return value;
}
export const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/\s+/gu," ").trim();
export const contactKey=(s:string)=>s.includes("@") ? s.toLowerCase() : s.replace(/[ ()+-]/g,"");
export function parseProfile(input: unknown) {
  const r=record(input,["branchId","name","source","notes","tags","contacts","addresses","interaction","confirmDuplicate"]);
  const tags=list(r.tags,"tags",12).map(v=>text(v,"tag",32));
  if (new Set(tags.map(normalize)).size!==tags.length) reject("tags");
  const contacts=list(r.contacts,"contacts").map(v=>{
    const {kind,value,allowed,evidence}=record(v,["kind","value","allowed","evidence"]);
    const channel=text(value,"contact",160);
    if (kind!=="EMAIL" && kind!=="PHONE") reject("channel");
    if (kind==="EMAIL" ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(channel) :
      !/^\+?[0-9 ()-]+$/.test(channel) || !/^\d{7,15}$/.test(contactKey(channel))) reject("contact");
    if (typeof allowed!=="boolean") reject("permission");
    return {kind:kind as "EMAIL"|"PHONE",value:channel,allowed,evidence:text(evidence,"consent source",160,!allowed)};
  });
  if (new Set(contacts.map(c=>contactKey(c.value))).size!==contacts.length) reject("contacts");
  const addresses=list(r.addresses,"addresses").map(v=>{
    const address=record(v,["label","address"]);
    return {label:text(address.label,"address label",40),address:text(address.address,"address",400)};
  });
  if (typeof r.confirmDuplicate!=="boolean") invalid("confirmDuplicate");
  return {branchId:id(r.branchId),name:text(r.name,"name",120),source:text(r.source,"source",80),
    notes:text(r.notes,"notes",600,true),tags,contacts,addresses,interaction:text(r.interaction,"interaction",400,true),
    confirmDuplicate:r.confirmDuplicate};
}
export type Profile=ReturnType<typeof parseProfile>;
export type Contact=Profile["contacts"][number];
export function masked({kind,value,allowed}:Contact) {
  return {kind,allowed,masked:kind==="PHONE" ? "•••• "+contactKey(value).slice(-4) : Array.from(value)[0]+"•••@•••"};
}
