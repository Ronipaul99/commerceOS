import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {origin,setup,seed,root} from "./fixture.mjs";

test("ADJ07-03 damaged inbound, threshold, write-off, compensation and withdrawal",{timeout:210000},async()=>{
 const config=setup();
 await withWorkspaceFixture({origin,...config},async fixture=>{
   const a=await seed(fixture,config);
   const check=async(q)=>{
     const row=(await a.positions().expect(200)).body.items[0];
     assert.deepEqual([row.onHand,row.available,row.quarantined],["0","0",q]);
     assert.equal((await fixture.db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"0");
   };
   const intake=async quantity=>{
     const body=await a.inspect(quantity);
     const id=(await a.submit(body).expect(201)).body.requestId;
     await a.approve(id);
     await a.submit({...body,...await a.base()}).expect(409);
     return (await a.list("quarantine").expect(200)).body.items[0].id;
   };
   const write=async quarantineId=>({...await a.base(),kind:"WRITE_OFF",quarantineId,reasonCode:"UNUSABLE",intent:"CONFIRM_WRITE_OFF"});
   const first=await intake("2");
   await check("2");
   const body=await write(first);
   await a.submit(body).expect(409);
   const source=(await a.list("adjustment-sources").query({kind:"WRITE_OFF"}).expect(200)).body.items[0];
   assert.equal(source.quantity,"2");
   const id=(await a.submit({...body,intent:"REQUEST_REVIEW"}).expect(201)).body.requestId;
   await a.approve(id);
   await check("0");
   const fix=(await a.submit({...await a.base(),sourceType:"DISPOSITION",kind:"CORRECTION",sourceId:id,reasonCode:"ENTRY_ERROR"}).expect(201)).body.requestId;
   await a.approve(fix);
   await check("2");
   const small=await intake("1");
   const key=randomUUID(),direct=await write(small);
   a.p.grants[a.membershipId]=["make"];
   assert.equal((await a.positions()).body.items[0].writeOffReviewFrom,null);
   await a.submit(direct,key).expect(403);
   a.p.grants[a.membershipId]=["make","smallWrite"];
   const race=await Promise.all([a.submit(direct,key),a.submit(direct,key)]);
   for(const r of race){assert.equal(r.status,201);assert.equal(r.body.status,"POSTED");}
   assert.deepEqual(race[0].body,race[1].body);
   await a.submit(direct).expect(409);
   await a.submit(direct,key).expect(201);
   await check("2");
   const input=await a.inspect();
   const pending=(await a.submit(input).expect(201)).body.requestId;
   const tag=(await a.detail(pending,a.send).expect(200)).headers.etag;
   await a.decide(pending,tag,"cancel",{version:1,reasonCode:"WITHDRAWN"},undefined,a.send).expect(200);
   await a.submit({...input,replacesId:pending}).expect(201);
   await check("2");
   await a.post({quantity:"5"}).expect(201);
   const received=await a.inspect();
   await a.submit({...received,reasonCode:"DAMAGED"}).expect(404);
   const intakeId=(await a.submit(received).expect(201)).body.requestId;
   await a.approve(intakeId);
   const row=(await a.positions()).body.items[0];
   assert.deepEqual([row.onHand,row.quarantined,row.available],["5","3","5"]);
   const error=await a.submit({...await a.base(),sourceType:"DISPOSITION",kind:"CORRECTION",sourceId:intakeId,reasonCode:"ENTRY_ERROR"}).expect(201);
   await a.approve(error.body.requestId);
   const after=(await a.positions()).body.items[0];
   assert.deepEqual([after.onHand,after.quarantined,after.available],["5","2","5"]);
   await fixture.db.query("UPDATE role_assignments SET approval_unit_code='EA' WHERE membership_id=$1",[a.member]);
   const piece={...a.p,variantId:a.second,inspected:[{id:randomUUID(),reference:"PIECE",unit:"EA",quantity:"1",reason:"DAMAGED"}]};
   config.positions.set(a.tenantId,[piece]);
   const one={...a.position,variantId:a.second,expectedStockVersion:0,expectedQuarantineVersion:0,policyVersion:1,
     kind:"DAMAGED_INBOUND",inspectedLineId:piece.inspected[0].id,reasonCode:"DAMAGED"};
   const pieceId=(await a.submit(one).expect(201)).body.requestId;
   await a.approve(pieceId);
   await a.post({variantId:a.second,quantity:"1",reference:"ANOTHER"}).expect(409);
   await a.post({...a.otherBranch,variantId:a.second,quantity:"1",reference:"ANOTHER2"}).expect(409);
   await assert.rejects(fixture.db.query("UPDATE catalog_variants SET status='ARCHIVED' WHERE id=$1",[a.second]),{code:"P0305"});
   await a.send("get",root+"/"+pieceId).expect(200);
 });
});
