import {invalid} from "../http/contract.js";
import {conflict} from "../catalog-products/model.js";
import {record,id,text} from "../customers/model.js";

export type SocialPolicy=(tenant:string,member:string,branch:string)=>boolean;
export type Action="START"|"QUEUE"|"HOLD"|"CLOSE";
export const changed=(message:string):never=>conflict("SESSION_CONFLICT",message);
export function parse(action:Action,value:unknown){
  switch(action){
    case "START":{
      const r=record(value,["branchId","channel","reference","link"]);
      const channel=r.channel;
      if(typeof channel!=="string"||!["INSTAGRAM","FACEBOOK","WHATSAPP","OTHER"].includes(channel))invalid("channel");
      const link=text(r.link,"link",500,true);
      if(link){
        let url:URL;
        try{url=new URL(link);}catch{invalid("link");}
        if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash)invalid("link");
      }
      return {action,branchId:id(r.branchId),channel,reference:text(r.reference,"reference",100),link} as const;
    }
    case "QUEUE":{
      const r=record(value,["variantId","assigneeId"]);
      return {action,variantId:id(r.variantId),assigneeId:id(r.assigneeId)} as const;
    }
    case "HOLD":{
      const r=record(value,["queueVersion","customerId","assigneeId","quantity","note"]);
      const {queueVersion,quantity}=r;
      if(typeof queueVersion!=="number"||!Number.isSafeInteger(queueVersion)||queueVersion<2||queueVersion>2147483647)invalid("queueVersion");
      if(typeof quantity!=="string"||!/^([1-9]\d{0,15}|0)(\.\d{1,8})?$/.test(quantity)||!/[1-9]/.test(quantity))invalid("quantity");
      return {action,queueVersion,quantity,customerId:id(r.customerId),assigneeId:id(r.assigneeId),note:text(r.note,"note",400,true)} as const;
    }
    case "CLOSE":
      if(record(value,["confirmed"]).confirmed!==true)invalid("confirmed");
      return {action} as const;
  }
}
