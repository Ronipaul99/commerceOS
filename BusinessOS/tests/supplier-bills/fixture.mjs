import {randomUUID} from "node:crypto";
import {setup as receiving,seed as purchase} from "../goods-receipts/fixture.mjs";
export {origin} from "../goods-receipts/fixture.mjs";

export function setup(){
  const revoked=new Set();
  return {...receiving(),revoked,billPolicy:(tenant,member,action)=>!revoked.has(member+action)};
}
export async function seed(f,config,name="Tenant A",partial=true){
  const a=await purchase(f,config,name);
  const first=(await a.receive(partial?a.delivery():a.delivery("ONE","10","10","0")).expect(201)).body;
  const receipts=[first.id];
  if(partial){
    const adjustment=(await a.get("/"+first.id)).body.lines[0].dispositions[0];
    await a.approve(adjustment.adjustmentId);
    receipts.push((await a.receive(a.delivery("TWO","4","4","0"),"2-1").expect(201)).body.id);
  }
  const body={receiptIds:receipts,reference:"INV-A",invoiceDate:"2026-12-22",dueDate:"2027-01-21",shippingMinor:"0",
    totalMinor:"2500",note:"Private supplier evidence",lines:[{variantId:a.id,quantity:"10",unitCostMinor:"250",taxMinor:"0"}]};
  const current=partial?"2-2":"2-1";
  const save=(value=body,key=randomUUID(),tag=current)=>a.send("post","supplier-bills",value,tag,key);
  const read=(path="")=>a.send("get","supplier-bills"+path);
  return {...a,first,body,save,read,preview:value=>a.send("post","supplier-bills/preview",value,current)};
}
