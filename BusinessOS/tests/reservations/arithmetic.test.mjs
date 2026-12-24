import assert from "node:assert/strict";
import {test} from "node:test";
import {amount,decimal} from "../../apps/api/dist/inventory/model.js";
import {view} from "../../apps/api/dist/inventory/reservation-model.js";

test("RES06-01 exact decimals and exclusive deadline",()=>{
  for(const [q,scale] of [["1",0],["0.001",3],["9999999999999999.99999999",8]]) assert.equal(decimal(amount(q,scale)),q);
  for(const q of [1,"0","-1","1e3","1.2345","10000000000000000","NaN"]) assert.throws(()=>amount(q,3));
  assert.throws(()=>amount("0.1",0));
  const row={createdAt:new Date(0),expiresAt:new Date(60000),state:"ACTIVE"};
  assert.equal(view(row,new Date(59999)).state,"ACTIVE");
  assert.equal(view(row,row.expiresAt).state,"EXPIRED");
});
