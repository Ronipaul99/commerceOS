import {test} from "node:test";
import assert from "node:assert/strict";
import {effects,checkSize,parseRequest} from "../../apps/api/dist/inventory/adjustment-model.js";
import {canonicalQuantity} from "../../apps/api/dist/role-administration/policy.js";
test("ADJ07-01 exact legs, no rounding or partial piece",()=>{
  assert.equal(checkSize("1",0,true),100000000n);
  assert.equal(checkSize("0.001",3,false),100000n);
  assert.equal(checkSize("9999999999999999.99999999",8,false),999999999999999999999999n);
  for(const x of ["0","-1","1.1","0.01","0.000000001",1,"1e2","10000000000000000"]) assert.throws(()=>checkSize(x,0,true));
  assert.equal(canonicalQuantity("0.00000001"),undefined);
  assert.deepEqual(effects("QUARANTINE","1.25"),{sellableDelta:"-1.25",quarantineDelta:"1.25",restrictionDelta:"-1.25"});
  assert.equal(effects("DAMAGED_INBOUND","1").sellableDelta,"0");
  assert.throws(()=>parseRequest({kind:"QUARANTINE",actor:"self"}));
});
