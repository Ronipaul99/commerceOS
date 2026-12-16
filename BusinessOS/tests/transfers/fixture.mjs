import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setup as base,seed as stock,origin} from "../adjustments/fixture.mjs";
export {origin};
export const root="stock-transfers";
export function setup(){
 const config=base(), routes=new Map();
 config.inventory.transfers={enabled:t=>routes.has(t),accepting:t=>!config.paused.has(t),routes:t=>routes.get(t)??[]};
 return {...config,routes};
}
export async function seed(f,config,name="Tenant B",url=origin){
 const a=await stock(f,config,name,url);
 const picker=await a.staff(),receiver=await a.staff();
 for(const who of [picker,receiver]) await f.db.query(`INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,
 created_by_membership_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)`,
 [randomUUID(),a.tenantId,who.id,who.session.userId,a.otherBranch.branchId,a.membershipId,a.session.userId]);
 await f.db.query(`INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,
 created_by_membership_id,created_by_user_id,max_approval_quantity,approval_unit_code)
 VALUES($1,$2,$3,$4,$5,'BRANCH_MANAGER_STOCK',1,$6,$7,10,'KG')`,
 [randomUUID(),a.tenantId,a.member,a.manager.userId,a.otherBranch.branchId,a.membershipId,a.session.userId]);
 const route={id:randomUUID(),source:{...a.position,label:"Branch A"},destination:{...a.otherBranch,label:"Branch B"},
 policyVersion:1,maxLines:25,variants:[a.id,a.second],grants:{[picker.id]:["PICK","DISPATCH"],[receiver.id]:["RECEIVE","EXCEPTION"],
 [a.member]:["APPROVE","RESOLVE","CANCEL"]}};
 config.routes.set(a.tenantId,[route]);
 const create=(quantity="5",extra={},key)=>a.send("post",root,{routeId:route.id,policyVersion:1,lines:[{variantId:a.id,quantity}],...extra},undefined,key);
 const detail=(id,send=a.send)=>send("get",root+"/"+id);
 const actors={approve:a.reviewer,pick:picker.send,dispatch:picker.send,receive:receiver.send,exception:receiver.send,resolve:a.reviewer,cancel:a.send};
 const command=(id,action,body,tag,key,send=actors[action])=>send("post",root+"/"+id+"/"+action,body,undefined,key).set("If-Match",tag);
 const act=async(id,action,data={},status=200)=>{
   const view=await detail(id,actors[action]).expect(200);
   const result=await command(id,action,{expectedVersion:view.body.version,...data},view.headers.etag);
   assert.equal(result.status,status,action+" "+JSON.stringify(result.body));
   return result.body;
 };
 const prepare=async(quantity="5",until="dispatch",extra={})=>{
   const {transferId:id}=(await create(quantity,extra).expect(201)).body;
   for(const action of ["approve","pick","dispatch"]){await act(id,action);if(action===until) break;}
   return id;
 };
 return {...a,picker,receiver,route,create,detail,command,act,prepare};
}
