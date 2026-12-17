import {randomUUID} from "node:crypto";
import {api,origin,seed as stock,setup as inventory} from "../inventory/fixture.mjs";
import {seedBrowserMember} from "../workspaces/browser-fixture.mjs";
export {origin};
export const path="inventory/reservations";
export const cancellation={reasonCode:"CANCELLED",expectedVersion:1};
export function setup(){
  const config=inventory(), directory=new Map(), caller=Symbol("verified"), paused=new Set();
  const reservations={
    enabled:config.inventory.enabled, accepting:tenant=>!paused.has(tenant),
    policy:()=>({ttlSeconds:300,version:1}),lines:tenant=>directory.get(tenant)??[],
    authorize:async (_tx,actor)=>actor===caller
  };
  config.inventory.reservations=reservations;
  return {...config,directory,caller,paused,reservations,rolePolicy:async()=>({
    administerRoles:true,manageBranches:true,useOperationalPermissions:true,approvalUnitCodes:["EA"]})};
}
export async function seed(fixture,config,name="Tenant A",url=origin){
  const a=await stock(fixture,config,name,url);
  const lines=[];
  config.directory.set(a.tenantId,lines);
  const add=(members=[],changes={})=>{
    const sourceId=randomUUID();
    lines.push({...a.position,sourceId,branchLabel:"Main",locationLabel:"Primary",limit:"100",
      grants:Object.fromEntries(members.map(m=>[m.id,["read","hold","release"]])),...changes});
    return sourceId;
  };
  const staff=async()=>{
    const session=await fixture.session();
    const id=await seedBrowserMember(fixture,a.tenantId,session,"MEMBER");
    await fixture.db.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,"
      +"created_by_membership_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)",
    [randomUUID(),a.tenantId,id,session.userId,a.position.branchId,a.membershipId,a.session.userId]);
    return {session,id,send:api(fixture.app,url,session)};
  };
  return {...a,lines,add,staff};
}
export const hold=(actor,sourceId,quantity="1",key)=>actor.send("post",path,{sourceId,quantity},undefined,key);
export const release=(actor,id,key)=>actor.send("post",path+"/"+id+"/release",cancellation,undefined,key);
export const bind=(a,row)=>({...a.position,tenantId:a.tenantId,sourceId:row.sourceId,quantity:row.quantity,
  reservationId:row.id,allocationLineId:randomUUID(),expectedVersion:1});
