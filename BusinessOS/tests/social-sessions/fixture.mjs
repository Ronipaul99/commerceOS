import {setup,seed,origin} from "../reservations/fixture.mjs";
import {commitFixture} from "../import-commit/fixtures.mjs";
export {origin};
export function options(){
  const blocked=new Set();
  return {...commitFixture().options,...setup(),blocked,customerPolicy:()=>true,
    socialPolicy:(_tenant,_member,branch)=>!blocked.has(branch)};
}
export async function prepare(f,config,url=origin){
  const a=await seed(f,config,"Tenant A",url);
  const staff=await a.staff();
  const branchId=a.position.branchId;
  a.add([],{variantId:a.second});
  a.add();
  await a.post({variantId:a.second,quantity:"1"}).expect(201);
  const {body:{id:customerId}}=await a.send("post","customers",{name:"Sample Shopper",branchId,source:"Shop",tags:[],
    addresses:[],interaction:"",notes:"",confirmDuplicate:true,contacts:[]}).expect(201);
  const start={branchId,channel:"INSTAGRAM",reference:"Evening sale",link:"https://example.test/session"};
  const queue={variantId:a.second,assigneeId:staff.id};
  const booking={queueVersion:2,customerId,assigneeId:staff.id,quantity:"1",note:"Private request"};
  return {a,staff,start,queue,booking};
}
