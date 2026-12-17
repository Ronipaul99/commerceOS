import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { api } from "../inventory/fixture.mjs";
import { origin,setup,seed,ready,root } from "./fixture.mjs";

test("CNT08-02 full count, draft resume, two blind tallies, recount and atomic effects",{timeout:190000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config,"Tenant A",origin,true);
    await a.post({quantity:"10"}).expect(201);
    const opts=(await a.send("get","inventory/count-options").expect(200)).body;
    assert.equal(opts.locations[0].secondCount,true);
    const created=await a.create({mode:"FULL",variantIds:undefined}).expect(201);
    const id=created.body.countId;
    await a.create().expect(409);
    const view=(await a.detail(id).expect(200)).body;
    assert.equal(view.lines.length,2);
    const [kg,ea]=["KG","EA"].map(unit=>view.lines.find(line=>line.unit===unit));
    await a.change(id,"submit",{expectedVersion:1}).expect(409);
    await a.save(id,kg.id,{expectedVersion:1,quantity:"9"}).expect(200);
    const resumed=api(fixture.app,origin,await fixture.session(a.first.userId));
    await fixture.db.query(`INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)
      SELECT id,user_id,$1,$2,2 FROM sessions WHERE user_id=$3 AND id<>$4`,[a.tenantId,a.counter,a.first.userId,a.first.sessionId]);
    assert.equal((await a.detail(id,resumed).expect(200)).body.lines.find(l=>l.id===kg.id).quantity,"9");
    await a.save(id,ea.id,{expectedVersion:2,quantity:"0"}).expect(200);
    await a.change(id,"submit",{expectedVersion:3}).expect(200);
    assert.ok((await a.detail(id,a.verify).expect(200)).body.lines.every(l=>l.quantity===null));
    await a.save(id,kg.id,{expectedVersion:4,quantity:"8"},a.verify).expect(200);
    await a.save(id,ea.id,{expectedVersion:5,quantity:"0"},a.verify).expect(200);
    assert.equal((await a.change(id,"submit",{expectedVersion:6},a.verify).expect(200)).body.state,"NEEDS_RECOUNT");
    await a.change(id,"recount",{expectedVersion:7,reason:"TALLY_MISMATCH"},a.review).expect(200);
    const blind=(await a.detail(id).expect(200)).body;
    assert.equal(blind.round,2);
    assert.ok(blind.lines.every(l=>l.quantity===null));
    let version=8;
    for(const actor of [a.count,a.verify]) {
      for(const line of blind.lines) await a.save(id,line.id,{expectedVersion:version++,quantity:line.unit==="EA"?"0":"9"},actor).expect(200);
      await a.change(id,"submit",{expectedVersion:version++},actor).expect(200);
    }
    const review=await a.detail(id,a.review).expect(200);
    assert.equal(review.body.review.rows.find(l=>l.unit==="KG").variance,"-1");
    const key=randomUUID();
    const posted=await a.approve(id,version,review.headers.etag,key).expect(200);
    assert.deepEqual((await a.approve(id,version,review.headers.etag,key).expect(200)).body,posted.body);
    assert.equal((await a.read().expect(200)).body.items[0].onHand,"9");
    assert.equal((await a.detail(id,a.send).expect(200)).body.movements.length,1);
    assert.equal((await fixture.db.query("SELECT count(*) FROM stock_count_lines WHERE count_id=$1",[id])).rows[0].count,"4");
    const movement=(await a.detail(id,a.send)).body.movements[0];
    await a.send("post","inventory/adjustments",{...a.position,expectedVersion:2,reference:"FIX-COUNT",
      reversesId:movement.id,reasonCode:"ENTRY_ERROR"}).expect(409);
    await a.post({expectedVersion:2,reference:"COUNT/"+randomUUID()}).expect(422);
    assert.equal((await a.send("get",root).expect(200)).body.items.length,1);
  });
});

test("CNT08-02 single tally, no-variance close and cancellation",{timeout:170000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config);
    await a.post({quantity:"5"}).expect(201);
    const {id,version}=await ready(a,"5");
    const review=await a.detail(id,a.review).expect(200);
    await a.approve(id,version,review.headers.etag).expect(200);
    assert.equal((await a.detail(id,a.send)).body.movements.length,0);
    const second=(await a.create().expect(201)).body.countId;
    assert.equal((await a.change(second,"cancel",{expectedVersion:1,reason:"COUNT_CANCELLED"},a.send).expect(200)).body.state,"CANCELLED");
    assert.equal((await fixture.db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"1");
  });
});
