import assert from "node:assert/strict";
import { test } from "node:test";
import {classify,threshold} from "../../apps/api/dist/inventory/monitor-observation.js";
test("SM10-01 threshold precision, zero, disabled and non-sellable stock",()=>{
  for(const v of ["-1","1e3",0,"0.001","NaN","99999999999999999"])assert.throws(()=>threshold(v,2));
  assert.throws(()=>threshold("1.5",0));
  assert.equal(threshold("0",0),"0");
  assert.equal(classify("0",null),"OK");
  assert.equal(classify("0","0"),"LOW");
  assert.equal(classify("0.00000002","0.00000001"),"OK");
  assert.equal(classify(null,"5"),"OPEN");
});
