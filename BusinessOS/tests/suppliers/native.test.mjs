import { URL } from "node:url";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { performance } from "node:perf_hooks";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { csv, parseSupplier } from "../../apps/api/dist/suppliers/model.js";
import { merchant, supplier } from "./fixture.mjs";

const request = createRequire(new URL("../../apps/api/package.json", import.meta.url))("supertest");
const origin = "https://suppliers.example.test";

test("S1 closed supplier input, bounded quantities and spreadsheet-safe summaries", () => {
  const body = supplier(randomUUID());
  for (const change of [{branchIds:[]},{branchIds:[...body.branchIds,...body.branchIds]},{contacts:[{...body.contacts[0],admin:true}]},
    {bankLast4:"123456"},{bankAccount:"1234"},{paymentTerms:"\n"},{leadTimeDays:-1},{leadTimeDays:1.2},{taxId:"x".repeat(81)}]) {
    assert.throws(() => parseSupplier({...body,...change}));
  }
  assert.equal(parseSupplier({...body,leadTimeDays:0}).leadTimeDays,0);
  const result = csv([{...body,name:' =1,"ok"',paymentTerms:"+formula",id:randomUUID(),version:1}]);
  assert.ok(result.includes(`"' =1,""ok"""`) && result.includes(`"'+formula"`));
  assert.doesNotMatch(result,/sam@|TEST-ID|Private instructions/);
});

test("S2–S3 real supplier directory, purchase visibility, privacy and concurrent commands", {timeout:200_000}, t =>
  withWorkspaceFixture({origin,supplierAccess:()=>true},async fixture => {
    const {db,app} = fixture;
    const a = await merchant(fixture,"Tenant A"), b = await merchant(fixture,"Tenant B");
    const cashier = await fixture.session(undefined,false), standard = await fixture.session(undefined,false);
    const staffId = await seedBrowserMember(fixture,a.tenant,cashier,"MEMBER");
    await seedBrowserMember(fixture,a.tenant,standard,"OWNER");
    await db.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,created_by_membership_id,created_by_user_id) "
      + "VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)",[randomUUID(),a.tenant,staffId,cashier.userId,a.branches[0],a.membership,a.owner.userId]);
    const call = (actor,method="get",path="",body,key=randomUUID(),version=1) => {
      const operation = request(app.getHttpServer())[method]("/api/v1/suppliers"+path)
        .set("Origin",origin).set("X-Forwarded-Proto","https").set("X-Workspace-Context-Version","2");
      if (actor) operation.set("Cookie",actor.cookie).set("X-CSRF-Token",actor.csrf);
      if (method==="put") operation.set("If-Match",'"'+version+'"');
      if (body) operation.set("Idempotency-Key",key).send(body);
      return operation;
    };
    const body = supplier(a.branches[0]), key = randomUUID();
    const create = (payload, token) => call(a.owner,"post","",payload,token);
    await call(null).expect(401);
    await call(a.owner).set("X-Workspace-Context-Version","3").expect(409);
    await create(body).set("X-CSRF-Token","bad").expect(403);
    await create({...body,tenantId:b.tenant}).expect(400);
    await create({...body,bankAccount:"12345678"}).expect(400);
    await create({...body,branchIds:b.branches}).expect(404);
    await call(standard,"post","",body).expect(403);
    const start = performance.now();
    const receipts = await Promise.all(Array.from({length:6},()=>create(body,key).expect(201)));
    t.diagnostic("Six concurrent same-key submissions in "+Math.round(performance.now()-start)+" ms");
    const {id} = receipts[0].body;
    assert.ok(receipts.every(r=>r.body.id===id && r.body.version===1));
    const path="/"+id;
    await create({...body,name:"Other"},key).expect(409);
    await create(body).expect(409).expect(r=>assert.equal(r.body.code,"SUPPLIER_CODE_CONFLICT"));
    const other = {...body,name:"north  SUPPLY",code:"OTHER"};
    await create(other).expect(409).expect(r=>assert.equal(r.body.code,"SUPPLIER_DUPLICATE"));
    assert.equal((await db.query("SELECT * FROM supplier_events")).rowCount,1);
    await call(a.owner,"get",path).expect(200).expect(r=>assert.equal(r.body.contacts[0].email,"sam@example.test"));
    assert.ok(!(await db.query("SELECT private_data FROM suppliers")).rows[0].private_data.toString().includes("sam@"));
    for (const route of [path,"/export","/options","","/lookup?branchId="+a.branches[0]]) await call(cashier,"get",route).expect(403);
    for (const route of [path,"/export"]) await call(standard,"get",route).expect(403);
    await call(cashier,"post","",other).expect(403);
    await call(cashier,"put",path,{...body,status:"ARCHIVED"}).expect(403);
    await call(standard,"put",path,body).expect(403);
    assert.equal((await db.query("SELECT version FROM suppliers WHERE id=$1",[id])).rows[0].version,1);
    await call(b.owner,"get",path).expect(404);
    await call(b.owner,"put",path,supplier(b.branches[0])).expect(404);
    await call(b.owner,"get","/lookup?branchId="+a.branches[0]).expect(404);
    const lookup = (actor,branch) => call(actor,"get","/lookup?branchId="+branch).expect(200);
    for (const [actor,branch] of [[b.owner,b.branches[0]],[a.owner,a.branches[1]]]) {
      assert.deepEqual((await lookup(actor,branch)).body.items,[]);
    }
    const visible = (await lookup(a.owner,a.branches[0])).body.items;
    assert.equal(visible[0].id,id);
    assert.equal(visible[0].paymentTerms,"Due on delivery");
    assert.equal(visible[0].leadTimeDays,3);
    for (const field of ["contacts","notes","bankLast4","taxId"]) assert.ok(!(field in visible[0]));
    const file = await call(a.owner,"get","/export?q=north").expect(200);
    assert.match(file.text,/North Supply/);
    assert.doesNotMatch(file.text,/sam@|TEST-ID|Private instructions/);
    await assert.rejects(db.query("INSERT INTO supplier_branches VALUES($1,$2,$3)",[a.tenant,id,b.branches[0]]),{code:"23503"});
    await create({...other,confirmDuplicate:true}).expect(201);
    const cursor=(await call(a.owner,"get","?limit=1")).body.nextCursor;
    assert.ok(cursor);
    await call(b.owner,"get","?limit=1&cursor="+cursor).expect(400);
    await call(a.owner,"get","?limit=1&cursor="+cursor).expect(200);
    const edit = {...body,status:"ARCHIVED"};
    const race=await Promise.all([call(a.owner,"put",path,edit),call(a.owner,"put",path,edit)]);
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    assert.equal((await lookup(a.owner,a.branches[0])).body.items.some(row=>row.id===id),false);
    await call(a.owner,"put",path,{...body,branchIds:a.branches},randomUUID(),2).expect(200);
    assert.equal((await lookup(a.owner,a.branches[1])).body.items[0].id,id);
    await db.query("UPDATE branches SET status='ARCHIVED' WHERE id=$1",[a.branches[1]]);
    await call(a.owner,"get","/lookup?branchId="+a.branches[1]).expect(404);
    await db.query("CREATE FUNCTION supplier_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture' USING ERRCODE='40001'; END $$");
    await db.query("CREATE TRIGGER supplier_fault BEFORE INSERT ON supplier_events FOR EACH ROW EXECUTE FUNCTION supplier_fault()");
    const retry=randomUUID();
    await call(a.owner,"put",path,edit,retry,3).expect(503);
    assert.equal((await call(a.owner,"get",path)).body.version,3);
    await db.query("DROP TRIGGER supplier_fault ON supplier_events");
    await call(a.owner,"put",path,edit,retry,3).expect(200);
    assert.equal((await db.query("SELECT * FROM supplier_events WHERE supplier_id=$1",[id])).rowCount,4);
    const plan=await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM suppliers WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY id LIMIT 25",[a.tenant]);
    const info=plan.rows[0]["QUERY PLAN"][0];
    t.diagnostic("Fixture plan "+info.Plan["Node Type"]+" / "+info.Plan.Plans[0]["Node Type"]+" in "+info["Execution Time"]+" ms");
    await db.query("UPDATE tenant_memberships SET status='SUSPENDED' WHERE id=$1",[a.membership]);
    assert.equal((await call(a.owner)).status,403);
  }));
