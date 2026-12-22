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
import { contactKey } from "../../apps/api/dist/customers/model.js";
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

import { attest } from "./merge-fixture.mjs";
test("CM01 exact normalized lookup retains all digits and email aliases",()=>{
  assert.equal(contactKey("+91 (000) 001-2345"),"910000012345");
  assert.equal(contactKey("SAM@Example.test"),"sam@example.test");
  assert.notEqual(contactKey("sam+x@example.test"),contactKey("sam@example.test"));
  assert.notEqual(contactKey("0000012345"),contactKey("910000012345"));
});

test("CM02–08 proofs, approval, history, isolation, concurrency and delivery",{timeout:240000},t=>
  withWorkspaceFixture({origin,...commitFixture().options,customerPolicy:()=>true,customerMergePolicy:()=>true},async fixture=>{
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

    const branchId=a.branches[0],tenant=a.tenant;
    const body=(name,branch=branchId)=>({...profile(branch),name,interaction:"Visit "+name,notes:"Notes "+name,confirmDuplicate:true});
    const add=async(name,actor=a.owner,branch=branchId)=>(await call(actor,"post","",body(name,branch)).expect(201)).body.id;
    const x=await add("First"),y=await add("Second"),z=await add("Third");
    const foreign=await add("Other",b.owner,b.branches[0]),other=await add("East",a.owner,a.branches[1]);
    const get=(target,path="",actor=a.owner)=>call(actor,"get","/"+target+path);
    const matches=()=>get(y,"/duplicates");
    const preview=(sourceId=x,targetId=y)=>call(a.owner,"post","/merge/preview",{sourceId,targetId});
    const command=p=>({sourceId:p.source.id,targetId:p.target.id,sourceVersion:p.source.version,targetVersion:p.target.version,
      previewToken:p.previewToken,confirmed:true,reasonCode:"DUPLICATE_ENTRY",corroborated:true});
    const confirm=(payload,key=randomUUID(),actor=a.owner)=>call(actor,"post","/merge",payload,key);
    assert.deepEqual((await matches().expect(200)).body.items,[]);
    await preview().expect(422);
    await preview(y,y).expect(422);
    await preview(x,foreign).expect(404);
    await preview(x,other).expect(404);
    await get(foreign,"/timeline").expect(404);
    await get(x,"/duplicates",standard).expect(403);
    await get(x,"/timeline",cashier).expect(403);
    await attest(db,b.tenant,foreign);
    for(const target of [x,y,z,other])await attest(db,tenant,target);
    const suggestions=(await matches().expect(200)).body.items;
    assert.equal(suggestions.length,2);
    assert.ok(suggestions.every(m=>m.confidence==="LIMITED"));
    const p=(await preview().expect(200)).body;
    assert.doesNotMatch(JSON.stringify(p),/example.test|00000 12345|Notes First|Example Street/);
    const first=command(p);
    await confirm(first).set("X-CSRF-Token","wrong").expect(403);
    await confirm(first).unset("Idempotency-Key").expect(400);
    await confirm(first,randomUUID(),standard).expect(403);
    await confirm({...first,sourceId:foreign}).expect(404);
    await confirm({...first,sourceId:other}).expect(404);
    await confirm({...first,confidence:"MULTI_CHANNEL"}).expect(400);
    await confirm({...first,confirmed:false}).expect(422);
    await confirm({...first,corroborated:false}).expect(422);
    await confirm({...first,sourceId:y,targetId:x}).expect(409);
    await confirm({...first,previewToken:first.previewToken+".tampered"}).expect(409);
    await confirm({...first,previewToken:first.previewToken.replace(/\.\d{13}\./,".1000000000000.")}).expect(409);
    await db.query("UPDATE customer_contact_proofs SET revoked_at=now() WHERE tenant_id=$1 AND customer_id=$2",[tenant,x]);
    await confirm(first).expect(409);
    await attest(db,tenant,x);
    await confirm(first).expect(409);
    const second=command((await preview().expect(200)).body);
    const edited=body("First");
    edited.contacts[0].allowed=false;
    edited.contacts[0].evidence="";
    await call(a.owner,"put","/"+x,edited).expect(200);
    await confirm(second).expect(409);
    await preview().expect(422);
    await attest(db,tenant,x,"EMAIL",2);
    await attest(db,tenant,y,"EMAIL",2);
    assert.equal((await preview().expect(200)).body.confidence,"SINGLE_CHANNEL");
    await attest(db,tenant,x);
    const service=app.get(Customers),auth=await app.get(WorkspaceService).resolve(a.owner.principal);
    const purchase=customerId=>({tenantId:tenant,branchId,customerId,purchaseId:randomUUID()});
    const older=purchase(x),newer=purchase(y);
    const stale=command((await preview().expect(200)).body);
    await service.linkPurchase(auth,older);
    await service.linkPurchase(auth,newer);
    await confirm(stale).expect(409);
    await db.query(`CREATE TABLE synthetic_sales_refs(tenant_id uuid,customer_id uuid,order_id uuid,invoice_id uuid,
      payment_id uuid,return_id uuid,FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id))`);
    for(const sale of [older,newer])await db.query("INSERT INTO synthetic_sales_refs VALUES($1,$2,$3,gen_random_uuid(),gen_random_uuid(),gen_random_uuid())",
      [tenant,sale.customerId,sale.purchaseId]);
    const snapshot=async()=>Promise.all(["customers","customer_contacts","customer_addresses","customer_events",
      "synthetic_sales_refs","stock_movements"].map(async table=>(await db.query("SELECT to_jsonb(r) data FROM "+table+" r ORDER BY 1")).rows));
    const before=await snapshot();
    const final=(await preview().expect(200)).body;
    assert.equal(final.confidence,"MULTI_CHANNEL");
    assert.equal(final.combinedPurchaseCount,2);
    assert.equal(final.permissionConflict,true);
    const payload=command(final),key=randomUUID();
    await db.query(`CREATE FUNCTION merge_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION
      'fixture' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER merge_fault BEFORE INSERT ON customer_merge_links FOR EACH ROW EXECUTE FUNCTION merge_fault();`);
    await confirm(payload,key).expect(503);
    await db.query("DROP TRIGGER merge_fault ON customer_merge_links");
    assert.equal((await db.query("SELECT * FROM outbox_events WHERE event_type='crm.customer_merged'")).rowCount,0);
    const [saved,retry]=await Promise.all([confirm(payload,key).expect(201),confirm(payload,key).expect(201)]);
    assert.deepEqual(saved.body,retry.body);
    await confirm({...payload,reasonCode:"CUSTOMER_CONFIRMED"},key).expect(409);
    assert.deepEqual(await snapshot(),before);
    await assert.rejects(db.query("DELETE FROM customer_merge_links"));
    for(const [from,to] of [[y,x],[x,z],[foreign,z],[other,z],[z,z]]){
      await assert.rejects(db.query(`WITH event AS (
        INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
          aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES(gen_random_uuid(),$1,$2,'crm.customer_merged',1,'CUSTOMER_MERGE',$3,1,gen_random_uuid(),$4,
          jsonb_build_object('mergeId',$3::uuid,'sourceId',$4::uuid,'targetId',$5::uuid),'customer-verification')
        RETURNING *)
        INSERT INTO customer_merge_links SELECT $1,$2,$3,$4,$5,$6,$7,correlation_id,event_id,
          (SELECT version FROM customers WHERE id=$4),(SELECT version FROM customers WHERE id=$5),now(),
          'LIMITED','DUPLICATE_ENTRY','direct','direct','direct',ARRAY['PHONE'],true FROM event`,
        [tenant,branchId,randomUUID(),from,to,a.membership,a.owner.userId]),{code:"23514"});
    }
    await call(a.owner,"put","/"+x,edited,randomUUID(),3).expect(409);
    assert.equal((await get(x).expect(200)).body.canonicalId,y);
    assert.equal((await get(y).expect(200)).body.purchases,2);
    const feed=(await get(y,"/timeline").expect(200)).body;
    assert.equal(feed.permissionConflict,true);
    assert.equal(feed.items.length,6);
    assert.equal(feed.items.filter(e=>e.kind==="MERGE").length,1);
    assert.ok(feed.items.some(e=>e.originalCustomerId===x && e.interaction==="Visit First"));
    assert.ok(feed.items.some(e=>e.originalCustomerId===y && e.purchaseId===newer.purchaseId));
    const audit=(await get(x,"/timeline?kind=MERGE").expect(200)).body;
    assert.deepEqual(audit.items[0].receipt,saved.body);
    assert.equal(audit.items[0].actorMembershipId,a.membership);
    const search=async query=>(await call(a.owner,"post","/search",{branchId,query,cursor:null}).expect(200)).body;
    assert.equal((await search("First")).items[0].id,y);
    assert.equal((await search("")).items.length,2);
    const forward=command((await preview(y,z).expect(200)).body);
    const reverse=command((await preview(z,y).expect(200)).body);
    const race=await Promise.all([confirm(forward),confirm(reverse)]);
    assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
    const active=race.find(r=>r.status===201).body.targetId;
    assert.equal((await get(x)).body.canonicalId,active);
    assert.equal((await get(active)).body.aliasCount,2);
    const select=customerId=>call(a.owner,"post","/selection",{branchId,customerId});
    await select(x).expect(200,{branchId,customerId:active});
    await select(null).expect(200,{branchId,customerId:null});
    assert.equal((await confirm(payload,key).expect(201)).body.mergeId,saved.body.mergeId);
    await service.linkPurchase(auth,older);
    for(let i=0;i<15;i++)await service.linkPurchase(auth,purchase(x));
    const page=(await get(active,"/timeline").expect(200)).body;
    assert.equal(page.purchases,17);
    assert.equal(page.items.length,20);
    const next=(await get(active,"/timeline?cursor="+page.nextCursor).expect(200)).body;
    assert.equal(next.items.length,3);
    await get(active,"/timeline?kind=MERGE&cursor="+page.nextCursor).expect(400);
    await service.linkPurchase(auth,purchase(y));
    await get(active,"/timeline?cursor="+page.nextCursor).expect(400);
    const left=await add("Left"),right=await add("Right");
    await attest(db,tenant,left);await attest(db,tenant,right);
    const pair=await Promise.all([left,right].map(async target=>command((await preview(active,target).expect(200)).body)));
    const competing=await Promise.all(pair.map(item=>confirm(item)));
    assert.deepEqual(competing.map(r=>r.status).sort(),[201,409]);
    const keeper=competing.find(r=>r.status===201).body.targetId;
    const start=performance.now();
    for(let i=0;i<20;i++)await attest(db,tenant,await add("Shared "+i));
    const batch=(await get(keeper,"/duplicates").expect(200)).body;
    assert.equal(batch.items.length,20);
    assert.equal((await get(keeper,"/duplicates?cursor="+batch.nextCursor).expect(200)).body.items.length,1);
    t.diagnostic("20 shared-number creates with proofs and two pages "+Math.round(performance.now()-start)+" ms");
    for(const [table,field] of [["customer_merge_links","target_id"],["customer_events","customer_id"],["customer_contact_proofs","customer_id"]]){
      const plan=(await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT * FROM "+table+" WHERE tenant_id=$1 AND "+field+"=$2",[tenant,keeper])).rows[0]["QUERY PLAN"][0];
      t.diagnostic(table+" "+plan.Plan["Node Type"]+" "+plan["Execution Time"]+" ms");
    }
    const events=await db.query("SELECT * FROM outbox_events WHERE event_type='crm.customer_merged'");
    assert.equal(events.rowCount,3);
    assert.doesNotMatch(JSON.stringify(events.rows),/example.test|Notes First|previewToken|Example Street/);
    const verifier=app.get(CustomerVerification);
    const claims=await verifier.claim(100);
    const job=claims.find(c=>c.job===events.rows[0].event_id);
    await verifier.process({...job,generation:job.generation+1});
    const count=async()=>Number((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='customer-verification'")).rows[0].count);
    assert.equal(await count(),0);
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE consumer='customer-verification'");
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startCustomerVerification(verifier,connection,"merge-"+randomUUID(),randomBytes(32));
      try{for(let i=0;i<220 && await count()<claims.length;i++)await setTimeout(100);}finally{await stop();}
    });
    await verifier.process(job);
    assert.equal(await count(),claims.length);
    t.diagnostic(claims.length+" verified deliveries including all three merges");
  }));
