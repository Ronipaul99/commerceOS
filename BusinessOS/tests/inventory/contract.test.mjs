import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { origin,api,seed,setup } from "./fixture.mjs";

test("INV05-05 access, scope, invalid payloads, revocation and audit privacy",{timeout:150000},async()=>{
  const config=setup();
  await withWorkspaceFixture({origin,...config},async fixture=>{
    const {db}=fixture;
    const a=await seed(fixture,config,"Tenant A");
    const input={...a.position,expectedVersion:0,quantity:"1",reference:"PRIVATE-REFERENCE",operation:"RECEIPT"};
    const standard=await fixture.session(a.session.userId,false);
    await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
      +" VALUES($1,$2,$3,$4,2)",[standard.sessionId,standard.userId,a.tenantId,a.membershipId]);
    const basic=api(fixture.app,origin,standard);
    await basic("get","inventory/balances?"+a.query).expect(200);
    await basic("post","inventory/movements",input).expect(403);
    const staff=await fixture.session();
    const member=await seedBrowserMember(fixture,a.tenantId,staff,"MEMBER");
    await db.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,"
      +"created_by_membership_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)",
    [randomUUID(),a.tenantId,member,staff.userId,a.position.branchId,a.membershipId,a.session.userId]);
    const cashier=api(fixture.app,origin,staff);
    await cashier("post","inventory/movements",input).expect(403);
    await cashier("get","inventory/movements?"+a.query).expect(403);
    await a.post().set("X-CSRF-Token","invalid").expect(403);
    await a.post().set("X-Workspace-Context-Version","1").expect(409);
    await a.post().unset("Idempotency-Key").expect(400);
    for(const extra of [{quantity:1},{sourceType:"IMPORT"},{unit:"EA"},{actor:a.session.userId},{available:10}]) await a.post(extra).expect(400);
    await a.read().query({branchId:a.position.branchId}).expect(400);
    await db.query("DELETE FROM fixture_branch WHERE id=$1",[a.positions[1].branchId]);
    await a.post(a.positions[1]).expect(503);
    const key=randomUUID();
    const result=await a.post(input,key).expect(201);
    const audit=(await db.query("SELECT * FROM audit_logs WHERE resource_id=$1",[result.body.id])).rows;
    assert.equal(audit.length,1);
    assert.ok(!JSON.stringify(audit).includes(input.reference));
    assert.ok(!Object.keys(result.body).some(k=>/tenant|member|actor|cost|key|fingerprint/i.test(k)));
    await db.query("UPDATE tenant_memberships SET status='SUSPENDED' WHERE tenant_id=$1 AND id=$2",[a.tenantId,a.membershipId]);
    assert.ok([403,404,409].includes((await a.post(input,key)).status));
    assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"1");
  });
});
