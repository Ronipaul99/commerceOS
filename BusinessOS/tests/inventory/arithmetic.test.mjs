import { test } from "node:test";
import assert from "node:assert/strict";
import { amount, decimal, parse } from "../../apps/api/dist/inventory/model.js";

test("INV05-01 stock arithmetic preserves eight places and rejects invalid input",()=>{
  assert.equal(decimal(amount("0.1",1)+amount("0.2",1)),"0.3");
  assert.equal(decimal(amount("0.00000001",8)),"0.00000001");
  assert.equal(decimal(-amount("9999999999999999.99999999",8)),"-9999999999999999.99999999");
  for (const value of [0,1,0.1,"0","0.0","-2","NaN","1e0","1.0001","0.1 ","1.","00","10000000000000000"]) {
    assert.throws(()=>amount(value,3));
  }
  assert.throws(()=>amount("0.5",0));
  assert.throws(()=>parse({tenantId:"foreign"},false));
});
