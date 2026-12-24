import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { invalid } from "../http/contract.js";
import { id,record } from "../customers/model.js";

export type EnquiryPolicy=(tenant:string,member:string,branch:string)=>boolean;
export const stages=["NEW","CONTACTED","QUOTED","WON","LOST","EXPIRED"] as const;
export type Stage=typeof stages[number];
export const channels=["INSTAGRAM","WHATSAPP","FACEBOOK","PHONE","IN_STORE","OTHER"] as const;
export const closed=(stage:Stage)=>stage==="WON" || stage==="LOST" || stage==="EXPIRED";
export const fail=(message:string):never=>{throw new UnprocessableEntityException({code:"VALIDATION_FAILED",message});};
export function conflict(message:string):never {
  throw new ConflictException({code:"ENQUIRY_CONFLICT",message});
}
export function choice<T extends string>(value:unknown,choices:readonly T[],field:string):T{
  if(typeof value!=="string" || !choices.includes(value as T))invalid(field);
  return value as T;
}
function field(value:unknown,max:number,name:string,required=false){
  if(typeof value!=="string" || value.length>max || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value) ||
    (required && !value.trim()))invalid(name);
  return value.trim().normalize("NFC");
}
function schedule(row:Record<string,unknown>){
  const dueAt=row.dueAt;
  if(typeof dueAt!=="string" || !/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(dueAt) ||
    !Number.isFinite(Date.parse(dueAt)) || new Date(dueAt).toISOString()!==dueAt)invalid("dueAt");
  return {assigneeId:id(row.assigneeId),dueAt};
}
export function parseCreate(input:unknown){
  const row=record(input,["branchId","customerId","channel","priority","interest","budgetMinor","note","assigneeId","dueAt"]);
  const budgetMinor=row.budgetMinor;
  if(budgetMinor!==null && (typeof budgetMinor!=="string" || !/^(0|[1-9]\d{0,13})$/.test(budgetMinor)))invalid("budgetMinor");
  return {action:"CREATE" as const,branchId:id(row.branchId),customerId:row.customerId===null?null:id(row.customerId),
    channel:choice(row.channel,channels,"channel"),priority:choice(row.priority,["NORMAL","HIGH"] as const,"priority"),
    interest:field(row.interest,160,"interest",true),budgetMinor,note:field(row.note,800,"note"),...schedule(row)};
}
export function parseChange(input:unknown,route:"activities"|"followups"){
  const base=["action","note"];
  const row=record(input,[...base,"stage","reason","photo","dueAt","assigneeId"]);
  const action=choice(row.action,["NOTE","STAGE","REOPEN","SCHEDULE","COMPLETE"] as const,"action");
  if((route==="followups")!==(action==="SCHEDULE"||action==="COMPLETE"))invalid("action");
  const note=field(row.note,800,"note",action==="NOTE"||action==="COMPLETE");
  switch(action){
    case "NOTE":{
      record(input,[...base,"photo"]);
      const photo=row.photo;
      if(photo!==null && (typeof photo!=="string" || photo.length>49152 || !photo.length ||
        Buffer.from(photo,"base64").toString("base64")!==photo))invalid("photo");
      return {action,note,photo};
    }
    case "STAGE":{
      record(input,[...base,"stage","reason"]);
      const stage=choice(row.stage,stages,"stage");
      const reason=choice(row.reason,stage==="LOST"?["PRICE","NO_INTEREST","OTHER"]:stage==="EXPIRED"?["NO_RESPONSE"]:["CONFIRMED"],"reason");
      return {action,stage,note,reason};
    }
    case "SCHEDULE":case "REOPEN":
      record(input,[...base,"assigneeId","dueAt"]);
      return {action,note,...schedule(row)};
    case "COMPLETE":
      record(input,base);
      return {action,note};
  }
}

export function advance(from:Stage,to:Stage) {
  if(closed(from) || !(to==="LOST" || to==="EXPIRED" || (from==="NEW" && to==="CONTACTED") ||
    (from==="CONTACTED" && to==="QUOTED") || (from==="QUOTED" && to==="WON"))){
    conflict("This stage change is unavailable. Reload the enquiry.");
  }
  return to;
}
