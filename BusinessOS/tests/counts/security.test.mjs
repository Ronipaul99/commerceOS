import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { origin,setup,seed,ready,root } from "./fixture.mjs";

test("CNT08-04 role, tenancy, blind projection, cap and revoked replay",{timeout:170000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const a=await seed(fixture,config),b=await seed(fixture,config,"Tenant B");
    await a.post({quantity:"20"}).expect(201);
    const {id,line,version}=await ready(a,"8");
    for(const client of [b.send,b.review,b.count,a.verify]) await a.detail(id,client).expect(404);
    const blind=(await a.detail(id).expect(200)).body;
    assert.equal(blind.lines[0].quantity,"8");
    for(const field of ["expected","stockVersion","variance","onHand","review","verified","allocated","movementId"])
      assert.ok(!JSON.stringify(blind).includes('"'+field+'"'));
    const csrf=a.save(id,line.id,{expectedVersion:version,quantity:"5"}).unset("X-CSRF-Token");
    await csrf.expect(403);
    await a.create({expected:"20"}).expect(400);
    await a.create({verifierMembershipId:a.counter}).expect(422);
    await b.change(id,"approve",{expectedVersion:version},b.review).set("If-Match",'"'+"0".repeat(64)+'"').expect(404);
    const review=await a.detail(id,a.review).expect(200);
    assert.equal(review.body.review.canApprove,false);
    await a.approve(id,version,review.headers.etag).expect(403);
    await a.approve(id,version,review.headers.etag,undefined,a.send).expect(403);
    await a.approve(id,version,review.headers.etag,undefined,a.count).expect(403);
    await fixture.db.query("UPDATE role_assignments SET max_approval_quantity=12 WHERE membership_id=$1",[a.member]);
    const allowed=await a.detail(id,a.review).expect(200);
    assert.equal(allowed.body.review.canApprove,true);
    const key=randomUUID();
    await a.approve(id,version,review.headers.etag,key).expect(409);
    await a.approve(id,version,allowed.headers.etag,key).expect(200);
    await a.approve(id,version,allowed.headers.etag,key).expect(200);
    await fixture.db.query("UPDATE role_assignments SET expires_at=now() WHERE membership_id=$1",[a.member]);
    await a.approve(id,version,allowed.headers.etag,key).expect(404);
    await a.detail(id,a.review).expect(404);
    await a.review("get",root).expect(200);
    assert.equal((await a.review("get",root).expect(200)).body.items.length,0);
    await a.save(id,randomUUID(),{expectedVersion:version+1,quantity:"0",actor:"another"}).expect(400);
    delete a.policy.counters[a.counter];
    await a.detail(id).expect(404);
  });
});
