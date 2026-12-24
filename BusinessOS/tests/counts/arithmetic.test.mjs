import assert from "node:assert/strict";
import { test } from "node:test";
import { countQuantity,parseCreate } from "../../apps/api/dist/inventory/count-model.js";
test("CNT08-01 exact counting, zero, precision and shape",()=>{
  assert.equal(countQuantity("0",0,true),"0");
  assert.equal(countQuantity("1",0,true),"1");
  assert.equal(countQuantity("9999999999999999.99999999",8,false),"9999999999999999.99999999");
  for(const input of ["",2,"-1","1e5","1.00","0.1","2","10000000000000000"]) assert.throws(()=>countQuantity(input,0,true));
  assert.throws(()=>parseCreate({mode:"CYCLE",tenantId:"fake"}));
});
