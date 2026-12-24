import { randomUUID } from "node:crypto";
import { api } from "../inventory/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { setup as inventory,seed as stock,origin } from "../reservations/fixture.mjs";
export {origin};
export const root="inventory/adjustment-requests";
export function setup(){
  const config=inventory(),positions=new Map(),paused=new Set();
  config.inventory.adjustments={enabled:t=>positions.has(t),accepting:t=>!paused.has(t),positions:t=>positions.get(t)??[]};
  return {...config,positions,paused,rolePolicy:async()=>({administerRoles:true,manageBranches:true,
    useOperationalPermissions:true,approvalUnitCodes:["KG","EA"]})};
}
export async function seed(fixture,config,name="Tenant A",url=origin){
  const a=await stock(fixture,config,name,url);
  const manager=await fixture.session();
  const member=await seedBrowserMember(fixture,a.tenantId,manager,"MEMBER");
  const role=async unit=>{
    await fixture.db.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,"
      +"created_by_membership_id,created_by_user_id,max_approval_quantity,approval_unit_code)"
      +" VALUES($1,$2,$3,$4,$5,'BRANCH_MANAGER_STOCK',1,$6,$7,10,$8)",
    [randomUUID(),a.tenantId,member,manager.userId,a.position.branchId,a.membershipId,a.session.userId,unit]);
  };
  await role("KG");
  const send=api(fixture.app,url,manager);
  const p={...a.position,branchLabel:"Main",locationLabel:"Primary",version:1,reviewFrom:"2",verifiedErrors:[],
    grants:{[member]:["details","approve","reject","clear"],[a.membershipId]:["make","smallWrite"]},inspected:[]};
  config.positions.set(a.tenantId,[p]);
  const positions=()=>a.send("get","inventory/adjustment-positions");
  const base=async()=>{
    const position=(await positions().expect(200)).body.items[0];
    return {...a.position,expectedStockVersion:position.stockVersion,expectedQuarantineVersion:position.quarantineVersion,policyVersion:p.version};
  };
  const damage=async(quantity="1",ref="SHELF-1")=>({...await base(),kind:"QUARANTINE",quantity,reference:ref,reasonCode:"DAMAGED"});
  const inspect=async(quantity="1")=>{
    const id=randomUUID();
    p.inspected.push({id,quantity,reference:"IN-"+(p.inspected.length+1),unit:"KG",reason:"DEFECTIVE"});
    return {...await base(),kind:"DAMAGED_INBOUND",inspectedLineId:id,reasonCode:"DEFECTIVE"};
  };
  const submit=(body,key)=>a.send("post",root,body,undefined,key);
  const detail=(id,client=send)=>client("get",root+"/"+id);
  const decide=(id,tag,action="approve",body={version:1},key,client=send)=>
    client("post",root+"/"+id+"/"+action,body,undefined,key).set("If-Match",tag);
  const approve=async id=>{
    const tag=(await detail(id).expect(200)).headers.etag;
    return (await decide(id,tag).expect(200)).body;
  };
  return {...a,p,otherBranch:a.positions[1],positions,base,damage,inspect,submit,detail,decide,approve,manager,member,reviewer:send,
    list:(path)=>a.send("get","inventory/"+path+"?"+a.query)};
}
