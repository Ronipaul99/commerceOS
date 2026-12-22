import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { PricingService } from "../../apps/api/dist/pricing/service.js";
import { WorkspaceService } from "../../apps/api/dist/workspaces/service.js";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { api, origin, price, seed, setup } from "./fixture.mjs";

test("M03.04 scopes, schedules, discount authority, overrides, audit and reprice", { timeout: 210_000 }, async t => {
  const config = setup();
  await withWorkspaceFixture({ origin, ...config }, async fixture => {
    const { db } = fixture;
    const a = await seed(fixture, config, "Tenant A");
    const b = await seed(fixture, config, "Tenant B");
    const { send, input, path, root, id, rights } = a;
    const quote = body => send("post", "pricing/preview", body);
    const denied = await fixture.session();
    const cashier = await seedBrowserMember(fixture, a.tenantId, denied, "MEMBER");
    await db.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,"
      + "created_by_membership_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)",
      [randomUUID(), a.tenantId, cashier, denied.userId, input.branchId, a.membershipId, a.session.userId]);
    const internal = fixture.app.get(PricingService);
    const authority = fixture.app.get(WorkspaceService);
    const reprice = priorProof => fixture.dbPort.transaction(async tx => {
      const auth = await authority.lockAuthority(tx, a.session.principal);
      return internal.reprice(tx, auth, { ...input, priorProof });
    });
    await api(fixture.app, origin, denied)("post", "pricing/preview", { ...input, orderDiscount: { amountMinor: "1" } }).expect(403);
    await b.send("get", path).expect(404);
    const normal = await fixture.session(a.session.userId, false);
    await db.query("INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version)"
      + " VALUES($1,$2,$3,$4,2)", [normal.sessionId, normal.userId, a.tenantId, a.membershipId]);
    await api(fixture.app, origin, normal)("put", path, price, 1).expect(403);
    const allowed = rights.branches;
    rights.branches = [a.branches[1]];
    await quote(input).expect(403);
    rights.branches = allowed;
    await quote({ ...input, channelCode: "UNAPPROVED" }).expect(403);
    await quote({ ...input, tenantId: b.tenantId }).expect(400);
    await send("get", path + "?branchId=" + b.branches[0]).expect(404);
    await send("get", path).set("X-Workspace-Context-Version", "1").expect(409);
    await send("get", path).expect(200).expect("ETag", '"1"');
    await send("put", path, price, 1).set("X-CSRF-Token", "invalid").expect(403);
    await quote(input).expect(422);
    const key = randomUUID();
    const initial = { ...price, costMinor: "330" };
    const { body: first } = await send("put", path, initial, 1, key).expect(200).expect("ETag", '"2"');
    await send("put", path, initial, 1, key).expect(200, first);
    await send("put", path, price, 1, key).expect(409);
    await send("put", path, price, 2).expect(409);
    const { body: original } = await quote(input).expect(200);
    assert.equal(original.payableMinor, "1004");
    const snapshot = await reprice(original.proof);
    assert.equal(snapshot.preview.payableMinor, original.payableMinor);
    assert.ok(snapshot.prices[0].costId);
    await quote({ ...input, lines: [{ ...input.lines[0], branchId: input.branchId }] }).expect(400);
    assert.equal(JSON.stringify(original).includes("cost"), false);
    const discounted = { ...input, orderDiscount: { amountMinor: "2" } };
    const { body: priced } = await quote(discounted).expect(200);
    assert.deepEqual([priced.subtotalMinor, priced.discountMinor, priced.payableMinor], ["1000","2","1002"]);
    await quote({ ...input, orderDiscount: { basisPoints: 1001 } }).expect(403);
    await quote({ ...input, lines: [{ ...input.lines[0], unitMinor: "1" }] }).expect(400);
    await quote({ ...discounted, lines: [{ ...input.lines[0], discount: { amountMinor: "1" } }] }).expect(422);
    await quote({ ...input, lines: [{ ...input.lines[0], quantity: "1.1234" }] }).expect(422);
    await quote({ ...input, branchId: b.branches[0] }).expect(404);
    const override = { previewInput: input, priorProof: original.proof, variantId: id, replacementMinor: "450", reason: "Sample adjustment" };
    await send("post", "pricing/overrides", { ...override, replacementMinor: "1" }).expect(403);
    const command = randomUUID();
    const { body: receipt } = await send("post", "pricing/overrides", override, null, command).expect(201);
    await send("post", "pricing/overrides", override, null, command).expect(201, receipt);
    assert.equal(receipt.preview.payableMinor, "902");
    await quote({ ...input, priorProof: receipt.preview.proof }).expect(200);
    assert.equal((await reprice(receipt.preview.proof)).preview.payableMinor, "902");
    await send("post", "pricing/overrides", { ...override, branchId: input.branchId }).expect(400);
    rights.overrideBps = 0;
    await quote({ ...input, priorProof: receipt.preview.proof }).expect(403);
    rights.overrideBps = 2000;
    rights.writeCost = false;
    await send("put", path, initial, 1, key).expect(403);
    rights.writeCost = true;
    rights.readCost = false;
    assert.equal("costMinor" in (await send("get", path)).body.windows[0], false);
    assert.equal("costMinor" in (await send("get", root + "/history")).body.items[0], false);
    rights.readCost = true;
    const replacement = { ...price, replacePriceId: first.priceId, saleMinor: "530" };
    const race = await Promise.all([send("put", path, replacement, 2), send("put", path, replacement, 2)]);
    assert.deepEqual(race.map(r => r.status).sort(), [200,409]);
    await quote({ ...input, priorProof: original.proof }).expect(409).expect(r => assert.equal(r.body.code, "PRICE_CHANGED"));
    await assert.rejects(reprice(original.proof), cause => cause.getStatus() === 409);
    const { body: saved } = await send("get", path).expect(200);
    assert.equal(saved.windows[0].costMinor, "330");
    const history = (await send("get", root + "/history?limit=1").expect(200)).body;
    assert.ok(history.nextCursor);
    await send("get", root + "/history?cursor=" + history.nextCursor).expect(200);
    await send("get", root + "/history?cursor=" + history.nextCursor + "a").expect(400);
    const rules = [
      [{ channelCode: "DIRECT" }, "CHANNEL"], [{ branchId: input.branchId }, "BRANCH"],
      [{ branchId: input.branchId, channelCode: "DIRECT" }, "BRANCH_CHANNEL"],
    ];
    for (const [scope, source] of rules) {
      await send("put", path, { ...price, ...scope, taxDisplay: "INCLUSIVE" }, 1).expect(200);
      const { body } = await quote(input).expect(200);
      assert.equal(body.lines[0].sourceScope, source);
      assert.equal(body.payableMinor, "1002");
    }
    const log = await db.query("SELECT action,changes FROM audit_logs WHERE tenant_id=$1 AND source_domain='PRICING'", [a.tenantId]);
    assert.equal(log.rows.length, 6);
    assert.equal(JSON.stringify(log.rows).includes("330"), false);
    await db.query("CREATE FUNCTION fail_price_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'failed'; END $$;"
      + "CREATE TRIGGER audit_failure BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_price_audit()");
    await send("put", path, { ...price, branchId: a.branches[1] }, 1).expect(500);
    await db.query("DROP TRIGGER audit_failure ON audit_logs");
    assert.equal((await send("get", path + "?branchId=" + a.branches[1])).body.revision, 1);
    const select = "SELECT id FROM prices WHERE tenant_id=$1 AND variant_id=$2 AND valid_from<=now()";
    await db.query("WITH added AS (INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes)"
      + " SELECT $1,gen_random_uuid(),product_id,'LOAD-'||n,'Load test','ACTIVE',false,attributes FROM catalog_variants"
      + " CROSS JOIN generate_series(1,10000) n WHERE tenant_id=$1 AND id=$2 RETURNING id)"
      + " INSERT INTO prices(tenant_id,id,list_id,variant_id,revision,valid_from,sale_minor,tax_display,policy_version,"
      + "recorded_at,membership_id,user_id) SELECT $1,gen_random_uuid(),p.list_id,added.id,p.revision,now(),p.sale_minor,"
      + "p.tax_display,p.policy_version,now(),p.membership_id,p.user_id FROM added CROSS JOIN prices p WHERE p.tenant_id=$1 AND p.id=$3",
      [a.tenantId, id, first.priceId]);
    await db.query("ANALYZE prices");
    t.diagnostic((await db.query("EXPLAIN ANALYZE " + select, [a.tenantId, id])).rows.map(row => row["QUERY PLAN"]).join(" "));
    const start = performance.now();
    for (let i = 0; i < 10; i++) await quote(input).expect(200);
    t.diagnostic("Ten previews over 10,000 additional priced variants in " + Math.round(performance.now() - start) + " ms");
    const when = new Date(Date.now() + 1500);
    const originalScope = (await quote(input)).body;
    await send("put", path, { ...price, branchId: input.branchId, channelCode: input.channelCode,
      replacePriceId: originalScope.lines[0].priceId, saleMinor: "555", validFrom: when.toISOString() }, 2).expect(200);
    const beforeCutover = (await quote(input).expect(200)).body;
    assert.equal(beforeCutover.lines[0].unitMinor, "501");
    await db.query("SELECT pg_sleep(1.6)");
    await quote({ ...input, priorProof: beforeCutover.proof }).expect(409);
    const afterCutover = (await quote(input)).body;
    assert.equal(afterCutover.lines[0].unitMinor, "555");
    const proof = afterCutover.proof;
    await db.query("INSERT INTO pricing_policies(tenant_id,version,currency,exponent,rounding,authority,effective_from)"
      + " VALUES($1,2,'INR',2,'HALF_EVEN','test-v1',now())", [a.tenantId]);
    await quote({ ...input, priorProof: proof }).expect(409);
    await quote(input).expect(422);
    await send("put", path, { ...price, branchId: input.branchId, channelCode: input.channelCode,
      replacePriceId: afterCutover.lines[0].priceId }, 3).expect(200);
    const missing = (await quote(input).expect(200)).body;
    assert.equal(missing.payableMinor, null);
    await assert.rejects(reprice(missing.proof), cause => cause.getStatus() === 422);
    await assert.rejects(db.query("UPDATE prices SET sale_minor=1 WHERE tenant_id=$1 AND id=$2", [a.tenantId, first.priceId]),
      /Immutable pricing record/);
    assert.deepEqual([missing.currency, missing.exponent], ["INR", 2]);
    for (const [version, currency, exponent] of [[3, "USD", 2], [4, "INR", 3]]) {
      await db.query("INSERT INTO pricing_policies(tenant_id,version,currency,exponent,rounding,authority,effective_from)"
        + " VALUES($1,$2,$3,$4,'HALF_EVEN','test-v1',now())", [a.tenantId, version, currency, exponent]);
      const blocked = await quote(input).expect(422);
      assert.equal(blocked.body.details.field, "currency");
    }
  });
});
