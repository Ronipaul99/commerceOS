import {setup,seed,origin} from "../inventory/fixture.mjs";
import {price} from "../pricing/fixture.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
export {origin};
export function options(){
  const config=setup();
  const blocked=new Set();
  return {...commitFixture().options,...config,blocked,customerPolicy:()=>true,quotationPolicy:(_tenant,_member,branch)=>!blocked.has(branch)};
}
export async function prepare(f,config,url=origin){
  const a=await seed(f,config,"Tenant A",url);
  const branchId=a.position.branchId;
  const {body:{id:customerId}}=await a.send("post","customers",{name:"Sample Shopper",branchId,source:"Shop",tags:[],
    addresses:[],interaction:"",notes:"",confirmDuplicate:true,contacts:[]}).expect(201);
  const {body:first}=await a.send("put",a.path,price,1).expect(200);
  const draft={branchId,customerId,lines:[{variantId:a.id,quantity:"1.25"}],depositMinor:"100",
    validUntil:new Date(Date.now()+86400000).toISOString()};
  return {a,first,draft};
}
