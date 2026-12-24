import {seed} from "./fixture.mjs";

export async function deliveryPlan(f,config){
  const a=await seed(f,config);
  await f.db.query("UPDATE role_assignments SET approval_unit_code='EA' WHERE membership_id=$1",[a.member]);
  config.units.set(a.tenantId+a.id,{unit:"EA",scale:0});
  config.positions.get(a.tenantId).push({...a.p,variantId:a.second});
  await f.db.query("UPDATE catalog_variants SET one_piece=false,barcode=CASE WHEN id=$2 THEN '000123' ELSE '000456' END WHERE tenant_id=$1",[a.tenantId,a.id]);
  const pair=(s,l)=>[{variantId:a.id,quantity:s},{variantId:a.second,quantity:l}];
  const draft={...a.draft,lines:pair("12","8").map((item,i)=>({...item,unitCostMinor:i?"12500":"10000",taxMinor:"0",taxNote:""})),
    cartons:[{supplierRef:"000BOX",lines:pair("10","4")},{lines:pair("2","4")}]};
  const {body:{id:orderId}}=await a.send("post","purchase-orders/planned",draft).expect(201);
  const path="purchase-orders/"+orderId;
  await a.send("post",path+"/approve",{},1).expect(201);
  const plan=async()=>(await a.send("get",path+"/plan").expect(200)).body.cartons;
  const [first,last]=await plan();
  const receipt={orderId,locationId:a.position.locationId,deliveryReference:"DEL-A",
    lines:pair("10","4").map(({variantId,quantity},i)=>({variantId,received:quantity,accepted:i?"3":"10",
      rejected:"0",damaged:i?"1":"0",inspectionNote:"Damaged packaging"}))};
  return {a,first,last,plan,orderId,receipt};
}
