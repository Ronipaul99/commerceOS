import { URL } from "node:url";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { performance } from "node:perf_hooks";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";
import { randomBytes } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { merchant } from "../suppliers/fixture.mjs";
import { withImportWorker } from "../imports/fixtures.mjs";
import { commitFixture } from "../import-commit/fixtures.mjs";
import { parseProfile } from "../../apps/api/dist/customers/model.js";
import { Customers } from "../../apps/api/dist/customers/service.js";
import { WorkspaceService } from "../../apps/api/dist/workspaces/service.js";
import { CustomerVerification, startCustomerVerification } from "../../apps/api/dist/customers/verification.js";

const request = createRequire(new URL("../../apps/api/package.json",import.meta.url))("supertest");
const origin="https://customers.example.test";
const profile=branchId=>({branchId,name:"Sample Shopper",source:"Counter",notes:"Private details",tags:["Regular"],
  contacts:[{kind:"PHONE",value:"+91 00000 12345",allowed:true,evidence:"In person"},
    {kind:"EMAIL",value:"sample@example.test",allowed:false,evidence:""}],
  addresses:[{label:"Home",address:"Example Street"},{label:"Office",address:"Second Street"}],
  interaction:"Visited counter",confirmDuplicate:false});

test("CRM1 closed profile, bounded channels and explicit permission evidence",()=>{
  const good=profile(randomUUID()),phone=good.contacts[0];
  for(const patch of [{tenantId:randomUUID()},{name:" "},{source:""},{contacts:[{...phone,evidence:""}]},
    {contacts:[{...phone,value:"bad"}]},{contacts:[{...phone,secret:true}]},{tags:["x","X"]},
    {addresses:Array(7).fill(good.addresses[0])},{contacts:[phone,{...phone,value:"+910000012345"}]}])
    assert.throws(()=>parseProfile({...good,...patch}));
  assert.deepEqual(parseProfile(good),good);
});

test("CRM2 customer privacy, concurrent edits, anonymous and known counter handoff, signed recovery",{timeout:240000},t=>
  withWorkspaceFixture({origin,...commitFixture().options,customerPolicy:()=>true},async fixture=>{
    const {db,app}=fixture;
    await db.query(await readFile("scripts/local/local-outbox-fixture.sql","utf8"));
    const a = await merchant(fixture,"Tenant A"), b = await merchant(fixture,"Tenant B");
    const cashier = await fixture.session(undefined,false), standard = await fixture.session(undefined,false);
    const staffId = await seedBrowserMember(fixture,a.tenant,cashier,"MEMBER");
    await seedBrowserMember(fixture,a.tenant,standard,"OWNER");
    await db.query("INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,created_by_membership_id,created_by_user_id) "
      + "VALUES($1,$2,$3,$4,$5,'CASHIER_SALES',1,$6,$7)",[randomUUID(),a.tenant,staffId,cashier.userId,a.branches[0],a.membership,a.owner.userId]);
    const call = (actor,method="get",path="",body,key=randomUUID(),version=1) => {
      const operation = request(app.getHttpServer())[method]("/api/v1/customers"+path)
        .set("Origin",origin).set("X-Forwarded-Proto","https").set("X-Workspace-Context-Version","2");
      if (actor) operation.set("Cookie",actor.cookie).set("X-CSRF-Token",actor.csrf);
      if (method==="put") operation.set("If-Match",'"'+version+'"');
      if (body) operation.set("Idempotency-Key",key).send(body);
      return operation;
    };
    const branchId=a.branches[0],body=profile(branchId),key=randomUUID();
    const search=(actor,branchId,query="",cursor=null)=>call(actor,"post","/search",{branchId,query,cursor});
    const save=(value=body,k=key)=>call(a.owner,"post","",value,k);
    const choose=customerId=>call(a.owner,"post","/selection",{branchId,customerId});
    await call(null,"get","/options").expect(401);
    await save().set("X-CSRF-Token","bad").expect(403);
    await save({...body,tenantId:b.tenant}).expect(400);
    await save({...body,branchId:b.branches[0]}).expect(404);
    await search(cashier,branchId).expect(403);
    await call(standard,"post","",body).expect(403);
    await choose(null).expect(200,{branchId,customerId:null});
    assert.equal((await db.query("SELECT * FROM customers")).rowCount,0);
    await db.query(`CREATE FUNCTION customer_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION
      'fixture' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER customer_fault BEFORE INSERT ON customer_events FOR EACH ROW EXECUTE FUNCTION customer_fault();`);
    await save().expect(503);
    await db.query("DROP TRIGGER customer_fault ON customer_events");
    for(const table of ["customers","customer_contacts","customer_addresses","customer_events"])
      assert.equal((await db.query("SELECT * FROM "+table)).rowCount,0);
    const [first,again]=await Promise.all([save().expect(201),save().expect(201)]);
    assert.deepEqual(first.body,again.body);
    const {id}=first.body,path="/"+id;
    await save({...body,notes:"different"}).expect(409);
    await save(body,randomUUID()).expect(409);
    await choose(id).expect(200,{customerId:id,branchId});
    await call(a.owner,"post","/selection",{branchId:a.branches[1],customerId:id}).expect(404);
    await search(b.owner,branchId,"Sample").expect(404);
    assert.deepEqual((await search(b.owner,b.branches[0],"sample@example.test").expect(200)).body.items,[]);
    await call(b.owner,"get",path).expect(404);
    await call(b.owner,"post",path+"/export",{}).expect(404);
    await call(b.owner,"put",path,{...body,branchId:b.branches[0]}).expect(404);
    const other=(await call(b.owner,"post","",{...body,name:"Tenant B shopper",branchId:b.branches[0]}).expect(201)).body;
    await call(b.owner,"post","/merge",{sourceId:id,targetId:other.id}).expect(404);
    await call(a.owner,"post","/merge",{sourceId:id,targetId:other.id}).expect(404);
    await call(a.owner,"post",path+"/merge",{targetId:other.id}).expect(404);
    await call(a.owner,"get","/"+other.id+"/history").expect(404);
    await call(a.owner,"post","/"+other.id+"/reveal",{}).expect(404);
    await choose(other.id).expect(404);
    assert.equal((await call(b.owner,"get","/"+other.id).expect(200)).body.version,1);
    assert.equal((await search(b.owner,b.branches[0],"sample@example.test").expect(200)).body.items[0].id,other.id);
    assert.equal((await call(a.owner,"get",path).expect(200)).body.version,1);
    await call(a.owner,"put",path,{...body,branchId:a.branches[1]}).expect(404);
    await call(a.owner,"post",path+"/export",{tenantId:b.tenant}).expect(400);
    await call(a.owner,"post","/selection",{branchId,customerId:null,email:"sample@example.test"}).expect(400);
    await call(a.owner,"post","/search",{branchId,query:"s",cursor:null}).set("X-Workspace-Context-Version","3").expect(409);
    await call(standard,"post",path+"/reveal",{}).expect(403);
    await call(standard,"post",path+"/export",{}).expect(403);
    await search(standard,branchId,"sample@example.test").expect(403);
    for(const query of ["sAm","+910000012345","SAMPLE@EXAMPLE.TEST"]){
      const hit=(await search(a.owner,branchId,query).expect(200)).body.items;
      assert.equal(hit[0].id,id);
      assert.doesNotMatch(JSON.stringify(hit),/00000|example.test|Street|Private details|In person/);
    }
    const reveal=(await call(a.owner,"post",path+"/reveal",{}).expect(200)).body;
    assert.deepEqual(reveal.addresses,body.addresses);
    assert.deepEqual(reveal.contacts,body.contacts);
    assert.deepEqual((await call(a.owner,"post",path+"/export",{}).expect(200)).body,reveal);
    assert.equal((await db.query("SELECT * FROM customer_access WHERE tenant_id=$1 AND customer_id=$2",[a.tenant,id])).rowCount,2);
    const changes={...body,interaction:"Permission withdrawn",contacts:body.contacts.map(c=>({...c,allowed:false,evidence:""}))};
    const edited=await Promise.all([1,2].map(()=>call(a.owner,"put",path,changes)));
    assert.deepEqual(edited.map(r=>r.status).sort(),[200,409]);
    const service=app.get(Customers),auth=await app.get(WorkspaceService).resolve(a.owner.principal);
    const purchase={tenantId:a.tenant,branchId,customerId:id,purchaseId:randomUUID()};
    await assert.rejects(service.linkPurchase(auth,{...purchase,tenantId:b.tenant}));
    assert.equal(await service.linkPurchase(auth,{...purchase,customerId:null}),null);
    for(let i=0;i<2;i++)assert.deepEqual(await service.linkPurchase(auth,purchase),{id,version:3});
    const detail=(await call(standard,"get",path).expect(200)).body;
    assert.equal(detail.purchases,1);
    assert.equal(detail.contacts[0].allowed,false);
    const history=(await call(a.owner,"get",path+"/history").expect(200)).body.items;
    assert.deepEqual(history.map(e=>e.action),["PURCHASE","UPDATE","CREATE"]);
    assert.equal(history[0].purchaseId,purchase.purchaseId);
    assert.equal(history[2].permissions[0].allowed,true);
    assert.equal(history[1].interaction,"Permission withdrawn");
    assert.equal((await call(standard,"get",path+"/history?before=3")).body.items[0].interaction,"");
    await assert.rejects(db.query("DELETE FROM customer_events"));
    await assert.rejects(db.query("DELETE FROM customer_access"));
    assert.equal((await db.query("SELECT * FROM stock_movements")).rowCount,0);
    for(const table of ["customers","customer_contacts","customer_addresses","customer_events","outbox_events"]){
      const dump=await db.query("SELECT * FROM "+table);
      assert.doesNotMatch(JSON.stringify(dump.rows),/Shopper|12345 |example.test|Street|Private details|In person/);
    }
    assert.equal((await db.query("SELECT count(*) FROM outbox_events WHERE consumer='customer-verification'")).rows[0].count,"4");
    await db.query("UPDATE branches SET status='ARCHIVED' WHERE tenant_id=$1 AND id=$2",[b.tenant,b.branches[0]]);
    await call(b.owner,"get","/"+other.id).expect(404);
    await search(b.owner,b.branches[0],"Tenant B").expect(404);
    const start=performance.now();
    for(let i=0;i<20;i++)await save({...body,name:"Example "+i,contacts:[],addresses:[]},randomUUID()).expect(201);
    const page=(await search(a.owner,branchId).expect(200)).body;
    assert.equal(page.items.length,20);
    await search(a.owner,a.branches[1],"",page.nextCursor).expect(400);
    assert.equal((await search(a.owner,branchId,"",page.nextCursor).expect(200)).body.items.length,1);
    t.diagnostic("20 sequential creates and 3 page requests "+Math.round(performance.now()-start)+" ms");
    const plan=(await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM customers WHERE tenant_id=$1 AND branch_id=$2 ORDER BY id LIMIT 21",
      [a.tenant,branchId])).rows[0]["QUERY PLAN"][0];
    t.diagnostic(plan.Plan.Plans[0]["Node Type"]+" "+plan["Execution Time"]+" ms");
    const verifier=app.get(CustomerVerification),[job]=await verifier.claim(1);
    await verifier.process({...job,generation:job.generation+1});
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[job.job]);
    const count=async()=>Number((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='customer-verification'")).rows[0].count);
    assert.equal(await count(),0);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startCustomerVerification(verifier,connection,"customers-"+randomUUID(),randomBytes(32));
      try{for(let i=0;i<150 && await count()<24;i++)await setTimeout(100);}finally{await stop();}
    });
    await verifier.process(job);
    assert.equal(await count(),24);
  }));
