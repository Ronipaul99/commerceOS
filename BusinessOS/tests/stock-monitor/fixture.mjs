import assert from "node:assert/strict";
import {setup as existing,seed as stock,origin} from "../adjustments/fixture.mjs";
import {StockSweep} from "../../apps/api/dist/inventory/stock-sweep.js";
export {origin};
export function setup(){
  const config=existing(), locations=new Map();
  config.inventory.monitor={pageSize:2,intervalSeconds:30,tenants:()=>[...locations.keys()],
    accepting:t=>!config.paused.has(t),locations:t=>locations.get(t)??[]};
  return {...config,locations};
}
export async function seed(f,config,name="Tenant A",url=origin){
  const a=await stock(f,config,name,url);
  const {branchId,locationId}=a.position;
  const l={branchId,locationId,label:"Main / Primary",investigators:[a.member]};
  config.locations.set(a.tenantId,[l]);
  const sweep=f.app.get(StockSweep);
  const list=(view="SETTINGS",send=a.send,extra="")=>send("get","inventory/stock-monitor?branchId="+branchId+"&locationId="+locationId+"&view="+view+extra);
  const set=(threshold,expectedVersion=0,key,send=a.send,extra={})=>send("post","inventory/stock-thresholds",
    {...a.position,threshold,expectedVersion,...extra},undefined,key);
  const review=(action,expectedVersion,send=a.reviewer,key)=>send("post","inventory/stock-investigations",
    {...a.position,action,expectedVersion},undefined,key);
  const run=async()=>{
    await f.db.query("UPDATE stock_sweeps SET due_at=now() WHERE tenant_id=$1",[a.tenantId]);
    const claims=await sweep.claim(25);
    assert.ok(claims.some(c=>c.tenant===a.tenantId));
    for(const c of claims)await sweep.process(c);
    return claims.find(c=>c.tenant===a.tenantId);
  };
  // Only a disposable, migrated database is supplied by withWorkspaceFixture.
  const corrupt=async n=>f.dbPort.transaction(async tx=>{
    await tx.query("ALTER TABLE stock_balances DISABLE TRIGGER protected_balance");
    await tx.query("UPDATE stock_balances SET on_hand=$3 WHERE tenant_id=$1 AND variant_id=$2",[a.tenantId,a.id,n]);
    await tx.query("ALTER TABLE stock_balances ENABLE TRIGGER protected_balance");
  });
  return {...a,list,set,review,run,corrupt,sweep};
}
