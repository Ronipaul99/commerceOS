import {randomUUID} from "node:crypto";
import {URL} from "node:url";
import {origin,setup as adjustments,seed as stock} from "../adjustments/fixture.mjs";
import {supplier} from "../suppliers/fixture.mjs";
export {origin};
export function setup(){
  const config=adjustments();
  return {...config,supplierAccess:()=>true,receiptPolicy:()=>true,purchasePolicy:{
    authorize:()=>({version:1,canApprove:true,reviewFromMinor:null}),unitFor:config.inventory.unitFor,
  }};
}
export async function seed(f,config,name="Tenant A"){
  const a=await stock(f,config,name,new URL(f.identity.issuer).origin);
  const {branchId,locationId,variantId}=a.position;
  const {body:vendor}=await a.send("post","suppliers",supplier(branchId)).expect(201);
  const draft={branchId,supplierId:vendor.id,supplierVersion:1,policyVersion:1,pricingVersion:1,
    expectedDate:"2027-01-15",shipping:"To warehouse",shippingMinor:"0",
    lines:[{variantId,quantity:"10",unitCostMinor:"250",taxMinor:"0",taxNote:""}]};
  const make=async(body=draft)=>{
    const order=(await a.send("post","purchase-orders",body).expect(201)).body.id;
    await a.send("post","purchase-orders/"+order+"/approve",{},1).expect(201);
    return order;
  };
  const orderId=await make();
  const get=path=>a.send("get","goods-receipts"+path);
  const order=()=>get("/orders/"+orderId);
  const delivery=(deliveryReference="DEL-001",received="6",accepted="5",damaged="1",rejected="0")=>({
    deliveryReference,invoiceReference:"INV-A",orderId,locationId,
    lines:[{variantId,received,accepted,damaged,rejected,lotReference:"BATCH-A",inspectionNote:"Crushed packaging"}],
  });
  const receive=(body,tag="2-0",key=randomUUID())=>a.send("post","goods-receipts",body,tag,key);
  return {...a,orderId,order,delivery,get,receive,draft,make};
}
