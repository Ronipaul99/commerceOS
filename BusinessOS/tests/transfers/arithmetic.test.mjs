import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {plan,quantity,inputs} from "../../apps/api/dist/inventory/transfer-model.js";
test("TR09-01 exact transfer conservation and validation",()=>{
 const id=randomUUID(), line={id,scale:8,accepted:"0.3",damaged:"0",dispatched:"1"};
 const run=(accepted,damaged)=>plan("RECEIVE",{state:"IN_TRANSIT",version:4},[line],
 {deliveryRef:"D1",reason:"DAMAGED",expectedVersion:4,lines:[{lineId:id,accepted,damaged}]});
 assert.equal(run("0.69999999","0.00000001").state,"EXCEPTION");
 assert.throws(()=>run("0.7","0.00000001"));
 assert.throws(()=>run("0","0"));
 for(const q of ["-1","0.1","1e1","NaN","11111111111111111"])assert.throws(()=>quantity(q,0));
 assert.throws(()=>inputs([{id},{id}],[],"id"));
});
