import { api } from "../inventory/fixture.mjs";
import { seed as stock, setup as adjustments, origin } from "../adjustments/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
export { origin };
export const root="inventory/counts";
export function setup(){
  const fixture=adjustments(), locations=new Map(), stopped=new Set();
  fixture.inventory.counts={enabled:t=>locations.has(t),accepting:t=>!stopped.has(t),locations:t=>locations.get(t)??[]};
  return {...fixture,locations,stopped};
}
export async function seed(fixture,config,name="Tenant A",url=origin,dual=false) {
  const a=await stock(fixture,config,name,url);
  const first=await fixture.session(),second=await fixture.session();
  const counter=await seedBrowserMember(fixture,a.tenantId,first,"MEMBER");
  const verifier=await seedBrowserMember(fixture,a.tenantId,second,"MEMBER");
  const counters={[counter]:"First counter",[verifier]:"Second counter"};
  const p={...a.position,branchLabel:"Main",locationLabel:"Primary",policyVersion:1,maxLines:25,secondCount:dual,
    zeroStockVariantIds:[a.second],counters,reviewers:[a.member]};
  config.locations.set(a.tenantId,[p]);
  const count=api(fixture.app,url,first),verify=api(fixture.app,url,second),review=a.reviewer;
  const create=(body={},key)=>a.send("post",root,{branchId:p.branchId,locationId:p.locationId,mode:"CYCLE",
    counterMembershipId:counter,verifierMembershipId:dual?verifier:undefined,policyVersion:1,variantIds:[a.id],...body},undefined,key);
  const detail=(id,send=count)=>send("get",root+"/"+id);
  const save=(id,line,body,send=count,key)=>send("put",root+"/"+id+"/lines/"+line,body,undefined,key);
  const change=(id,action,body,send=count,key)=>send("post",root+"/"+id+"/"+action,body,undefined,key);
  const approve=(id,version,tag,key,send=review)=>change(id,"approve",{expectedVersion:version},send,key).set("If-Match",tag);
  return {...a,fixture,policy:p,first,secondCounter:second,counter,verifier,count,verify,review,create,detail,save,change,approve};
}
export async function ready(a,quantity,body={}) {
  const id=(await a.create(body).expect(201)).body.countId;
  const line=(await a.detail(id).expect(200)).body.lines[0];
  const saved=await a.save(id,line.id,{expectedVersion:1,quantity}).expect(200);
  const submitted=(await a.change(id,"submit",{expectedVersion:saved.body.version}).expect(200)).body;
  return {id,line,version:submitted.version,state:submitted.state};
}
