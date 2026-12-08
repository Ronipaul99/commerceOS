import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { branch, client, employeesFixture, proofFrom, verified, waitForDelivery, withMailbox, workspace } from "./fixtures.mjs";

const origin = "https://workspace.example.test";
const staffAddress = "staff@example.test";
const cashier = branchId => ({ email: staffAddress, branchId, roleCode: "CASHIER_SALES", roleRevision: 1,
  assignmentExpiresAt: new Date(Date.now() + 2 * 86400000).toISOString(), maxApprovalQuantity: null, approvalUnitCode: null });
const endpoint = "staff-invitations/";

test("M029-01–05: local invite binding, branch and field guards, expiry, retry and offboarding", { timeout: 210_000 }, async t => {
  const fixture = employeesFixture();
  await withWorkspaceFixture({ origin, ...fixture.options }, async context => {
    const { app, db, identity, session } = context;
    const a = await workspace(context, fixture, "Tenant A"), b = await workspace(context, fixture, "Tenant B");
    const owner = client(app, a.owner, origin), outside = client(app, b.owner, origin);
    const a1 = await branch(context, owner, a.tenant, "A1"), a2 = await branch(context, owner, a.tenant, "A2");
    const b1 = await branch(context, outside, b.tenant, "B1");
    const intended = await verified(context, staffAddress), wrong = await verified(context, "wrong@example.test");
    const staff = client(app, intended, origin), other = client(app, wrong, origin, 1);
    const bMembership = await seedBrowserMember(context, b.tenant, intended, "MEMBER");
    const basic = await session(a.owner.userId, false);
    await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
      + " SELECT $1,user_id,tenant_id,membership_id,2 FROM session_workspace_contexts WHERE session_id=$2", [basic.sessionId, a.owner.sessionId]);
    await client(app, basic, origin).send("get", "employees").expect(403);
    const create = async (name, key = randomUUID()) => (await owner.send("post", "employees", { displayName: name }, { key }).expect(201)).body;
    const key = randomUUID(), employee = await create("Synthetic employee", key), employeePath = "employees/" + employee.id;
    assert.equal(employee.memberId, null);
    assert.equal((await create("Synthetic employee", key)).id, employee.id);
    await outside.send("get", employeePath).expect(404);
    await staff.send("post", "employees", { displayName: "Blocked" }).expect(403);
    const issue = async (path, input, version = 1) => (await owner.send("post", path + "/invitations", input, { version }).expect(202)).body;
    await owner.send("post", employeePath + "/invitations", cashier(b1), { version: 1 }).expect(404);
    await owner.send("post", employeePath + "/invitations", { ...cashier(a1), roleCode: "OWNER" }, { version: 1 }).expect(400);
    await owner.send("post", employeePath + "/invitations", { ...cashier(a1), assignmentExpiresAt: new Date().toISOString() }, { version: 1 }).expect(422);
    await owner.send("post", employeePath + "/invitations", { ...cashier(a1), salary: 1 }, { version: 1 }).expect(400);
    const start = performance.now();
    const invitation = await issue(employeePath, cashier(a1));
    assert.equal(invitation.deliveryStatus, "QUEUED");
    assert.equal(invitation.status, "PENDING");
    assert.ok(!JSON.stringify(invitation).includes(staffAddress));
    assert.equal((await db.query("SELECT count(*)::int AS n FROM tenant_memberships WHERE tenant_id=$1 AND user_id=$2",
      [a.tenant, intended.userId])).rows[0].n, 0);

    await withMailbox(identity, async mailbox => {
      const stop = await mailbox.start();
      try {
        const message = await mailbox.message(a.tenant, invitation.id);
        assert.equal(message.email, staffAddress);
        const input = proofFrom(message), command = { key: randomUUID() };
        const info = await waitForDelivery(() => owner.send("get", endpoint + invitation.id), "DELIVERED");
        assert.ok(!JSON.stringify(info).includes(input.proof));
        assert.ok(!JSON.stringify(info).includes(staffAddress));
        assert.equal((await other.send("post", endpoint + "accept", input).expect(404)).body.code, "INVITATION_UNAVAILABLE");
        await staff.send("post", endpoint + "accept", { ...input, workspaceId: b.tenant }).expect(404);
        await staff.send("post", endpoint + "accept", input, { csrf: "x" }).expect(403);
        const [first, replay] = await Promise.all([staff.send("post", endpoint + "accept", input, command),
          staff.send("post", endpoint + "accept", input, command)]);
        assert.equal(first.status, 200, first.body.code);
        assert.equal(replay.status, 200, replay.body.code);
        assert.deepEqual(first.body, replay.body);
        await staff.send("post", endpoint + "accept", input).expect(404);
        assert.equal((await staff.send("get", "tenants/current").expect(200)).body.tenant.id, b.tenant);
        const member = first.body.membershipId;
        await staff.select(member);
        const list = (await staff.send("get", "settings/branches").expect(200)).body.items;
        assert.deepEqual(list.map(row => row.id), [a1]);
        assert.ok(!JSON.stringify(list).includes("salary"));
        await staff.send("get", "employees").expect(403);
        await staff.send("get", "settings/branches/" + a2).expect(404);
        await staff.send("post", "role-assignments", { membershipId: member, ...cashier(a1), email: undefined, assignmentExpiresAt: undefined },
          { version: 1 }).expect(403);
        const linked = (await owner.send("get", employeePath).expect(200)).body;
        assert.equal(linked.id, employee.id); assert.equal(linked.memberId, member);
        assert.equal(linked.invitation.status, "ACCEPTED");
        const events = (await db.query("SELECT event_type,state,payload FROM outbox_events WHERE aggregate_id=$1 ORDER BY aggregate_version",
          [invitation.id])).rows;
        assert.deepEqual(events.map(item => [item.event_type, item.state]), [["staff.invitation.issued", "COMPLETED"],
          ["staff.invitation.accepted", "READY"]]);
        assert.ok(!JSON.stringify(events).includes(staffAddress) && !JSON.stringify(events).includes(input.proof));
        t.diagnostic("Issue, fixture delivery, acceptance and branch authorization: " + (performance.now() - start).toFixed(1) + " ms.");

        const assignment = (await db.query("SELECT id,expires_at FROM role_assignments WHERE tenant_id=$1 AND membership_id=$2", [a.tenant, member])).rows[0];
        assert.equal(assignment.expires_at.toISOString(), invitation.assignmentExpiresAt);
        await db.query("UPDATE role_assignments SET created_at=clock_timestamp()-interval '2 hours',"
          + "expires_at=clock_timestamp()-interval '1 hour' WHERE id=$1", [assignment.id]);
        assert.equal((await staff.send("get", "me/permissions").expect(200)).body.items.length, 0);
        assert.equal((await staff.send("get", "settings/branches").expect(200)).body.items.length, 0);
        const second = await session(intended.userId, false), otherSession = client(app, second, origin, 1);
        await otherSession.select(member);

        const offboard = { reasonCode: "EMPLOYMENT_ENDED", acknowledged: true };
        const removal = { version: linked.version, key: randomUUID() };
        const finished = (await owner.send("post", employeePath + "/offboard", offboard, removal).expect(200)).body;
        assert.equal(finished.employmentStatus, "TERMINATED");
        assert.equal(finished.id, employee.id);
        assert.equal(finished.memberId, member);
        assert.equal((await owner.send("post", employeePath + "/offboard", offboard, removal).expect(200)).body.version, finished.version);
        await staff.send("get", "settings/branches").expect(403);
        await otherSession.send("get", "me/permissions").expect(403);
        await staff.send("post", endpoint + "accept", input, command).expect(404);
        await staff.select(bMembership);
        assert.equal((await staff.send("get", "tenants/current").expect(200)).body.tenant.id, b.tenant);
        assert.equal((await db.query("SELECT status FROM role_assignments WHERE id=$1", [assignment.id])).rows[0].status, "REVOKED");
        await assert.rejects(db.query("DELETE FROM employee_access_audit WHERE employee_id=$1", [employee.id]), { code: "55000" });

        const pending = await create("Replacement fixture"), path = "employees/" + pending.id;
        mailbox.simulation.reject = true;
        const deferred = await issue(path, cashier(a1));
        await waitForDelivery(() => owner.send("get", endpoint + deferred.id), "FAILED");
        assert.equal((await db.query("SELECT payload FROM employee_invite_delivery WHERE invite_id=$1", [deferred.id])).rows[0].payload, null);
        assert.equal((await db.query("SELECT state FROM outbox_events WHERE aggregate_id=$1", [deferred.id])).rows[0].state, "DEAD_LETTER");
        await owner.send("post", endpoint + deferred.id + "/revoke", { reasonCode: "INVITE_REPLACED" }, { version: deferred.version }).expect(200);
        const version = (await owner.send("get", path).expect(200)).body.version;
        mailbox.simulation.reject = false;
        const newer = await issue(path, cashier(a1), version);
        await mailbox.message(a.tenant, newer.id);
      } finally { await stop(); }

      const expiredEmployee = await create("Expired invitation");
      const expired = await issue("employees/" + expiredEmployee.id, { ...cashier(a1), email: "wrong@example.test" });
      const restart = await mailbox.start();
      try {
        const old = proofFrom(await mailbox.message(a.tenant, expired.id));
        await db.query("UPDATE employee_invitations SET created_at=clock_timestamp()-interval '48 hours',"
          + "expires_at=clock_timestamp()-interval '24 hours' WHERE id=$1", [expired.id]);
        assert.equal((await owner.send("get", endpoint + expired.id).expect(200)).body.status, "EXPIRED");
        await other.send("post", endpoint + "accept", old).expect(404);
        const current = (await owner.send("get", "employees/" + expiredEmployee.id).expect(200)).body;
        const replacement = await issue("employees/" + expiredEmployee.id, { ...cashier(a1), email: "wrong@example.test" }, current.version);
        assert.notEqual(replacement.id, expired.id);
        await other.send("post", endpoint + "accept", old).expect(404);
      } finally { await restart(); }
    });

    await db.query("INSERT INTO employees(tenant_id,id,display_name) SELECT $1,gen_random_uuid(),'Synthetic '||i FROM generate_series(1,250) i", [a.tenant]);
    const first = (await owner.send("get", "employees?limit=25").expect(200)).body;
    assert.equal(first.items.length, 25); assert.ok(first.nextCursor);
    const second = (await owner.send("get", "employees?cursor=" + first.nextCursor).expect(200)).body;
    assert.ok(second.items.every(row => !first.items.some(previous => previous.id === row.id)));
    await outside.send("get", "employees?cursor=" + first.nextCursor).expect(400);
    const lookup = (await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM employees WHERE tenant_id=$1 AND id>$2 ORDER BY id LIMIT 25",
      [a.tenant, first.items.at(-1).id])).rows[0]["QUERY PLAN"][0];
    t.diagnostic("250 synthetic employees, scoped directory query " + lookup["Execution Time"] + " ms.");
  });
});
