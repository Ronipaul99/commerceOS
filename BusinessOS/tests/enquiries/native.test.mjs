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
import {Buffer} from "node:buffer";
import {configuration,photo,sharp} from "../catalog-media/fixture.mjs";
import {advance,parseCreate,parseChange} from "../../apps/api/dist/enquiries/model.js";
import {EnquiryVerification,startEnquiryVerification} from "../../apps/api/dist/enquiries/verification.js";
import {attest} from "../customers/merge-fixture.mjs";

const request=createRequire(new URL("../../apps/api/package.json",import.meta.url))("supertest");
const origin="https://enquiries.example.test";
const dueAt="2025-01-02T03:00:00.000Z";
const lead=(branchId,assigneeId,customerId=null)=>({branchId,customerId,channel:"INSTAGRAM",interest:"Blue bag",
  priority:"HIGH",budgetMinor:"129999",note:"Private inbound message",dueAt,assigneeId});

test("EN1 closed input, stage graph, INR precision and dates",()=>{
  const valid=lead(randomUUID(),randomUUID());
  for(const patch of [{budgetMinor:"1.11"},{currency:"USD"},{budgetMinor:"-1"},{channel:"SCRAPE"},
    {dueAt:"2025-02-29T03:00:00.000Z"},{interest:""},{send:true},{stage:"WON"}])
    assert.throws(()=>parseCreate({...valid,...patch}));
  for(const channel of ["INSTAGRAM","WHATSAPP","FACEBOOK","PHONE","IN_STORE","OTHER"])
    assert.equal(parseCreate({...valid,channel}).channel,channel);
  assert.throws(()=>parseChange({action:"NOTE",photo:"https://unsafe",note:"x"},"activities"));
  assert.throws(()=>parseChange({action:"COMPLETE",note:""},"followups"));
  for(const [from,to] of [["NEW","WON"],["QUOTED","NEW"],["LOST","WON"],["WON","EXPIRED"]])
    assert.throws(()=>advance(from,to));
});

test("EN3 social pipeline, privacy, linked tasks, transfer, concurrency and queue recovery",{timeout:240000},async t=>{
  const media=configuration();
  let restricted="",allowed="";
  const enquiryPolicy=(_tenant,member,branch)=>member!==restricted || branch===allowed;
  await withWorkspaceFixture({origin,...commitFixture().options,...media,customerPolicy:()=>true,customerMergePolicy:()=>true,enquiryPolicy},async f=>{
    const {app,db}=f;
    await db.query(await readFile("scripts/local/local-outbox-fixture.sql","utf8"));
    const a=await merchant(f,"Tenant A"),b=await merchant(f,"Tenant B");
    const staff=await f.session(),second=await f.session(),standard=await f.session(undefined,false);
    await seedBrowserMember(f,a.tenant,staff,"MEMBER");
    await seedBrowserMember(f,a.tenant,standard,"OWNER");
    const delegate=await seedBrowserMember(f,a.tenant,second,"OWNER");
    restricted=delegate;allowed=a.branches[0];
    const call=(actor,method,path,body,match,key=randomUUID())=>{
      const op=request(app.getHttpServer())[method]("/api/v1/"+path).set("Origin",origin)
        .set("X-Forwarded-Proto","https").set("X-Workspace-Context-Version","2");
      if(actor)op.set("Cookie",actor.cookie).set("X-CSRF-Token",actor.csrf);
      if(match!==undefined)op.set("If-Match",'"'+match+'"');
      if(body)op.set("Idempotency-Key",key).send(body);
      return op;
    };
    const profile=name=>({name,branchId:allowed,source:"Shop",tags:[],addresses:[],interaction:"",notes:"",confirmDuplicate:true,
      contacts:[{kind:"PHONE",value:"+91 00000 12345",allowed:true,evidence:"Counter"}]});
    const customer=async name=>(await call(a.owner,"post","customers",profile(name)).expect(201)).body.id;
    const cid=await customer("Shopper A"),keeper=await customer("Shopper B");
    const create=(body,key)=>call(a.owner,"post","enquiries",body,undefined,key);
    const list=(who=a.owner,suffix="")=>call(who,"get","enquiries?branchId="+a.branches[0]+suffix);
    const key=randomUUID(),body=lead(allowed,a.membership,cid);
    await list(null).expect(401);
    await list(staff).expect(403);
    await list(standard).expect(403);
    await list(b.owner).expect(404);
    await create(body).unset("Idempotency-Key").expect(400);
    await create(body).set("X-CSRF-Token","wrong").expect(403);
    await create({...body,branchId:b.branches[0]}).expect(404);
    await create({...body,assigneeId:b.membership}).expect(404);
    await create({...body,branchId:a.branches[1],assigneeId:delegate}).expect(404);
    await create({...body,branchId:a.branches[1]}).expect(404);
    await create({...body,tenantId:b.tenant}).expect(400);
    await db.query(`CREATE FUNCTION enquiry_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION
      'fault' USING ERRCODE='40001'; END $$;
      CREATE TRIGGER enquiry_fault BEFORE INSERT ON enquiry_activities FOR EACH ROW EXECUTE FUNCTION enquiry_fault();`);
    await create(body,key).expect(503);
    await db.query("DROP TRIGGER enquiry_fault ON enquiry_activities");
    assert.equal((await db.query("SELECT * FROM enquiries")).rowCount,0);
    assert.equal((await db.query("SELECT * FROM outbox_events WHERE consumer='enquiry-verification'")).rowCount,0);
    const [first,replayed]=await Promise.all([create(body,key).expect(201),create(body,key).expect(201)]);
    assert.deepEqual(replayed.body,first.body);
    await create({...body,note:"changed"},key).expect(409);
    await create({...body,interest:" BLUE  BAG "}).expect(409);
    const {id,taskId}=first.body;
    const read=(who=a.owner)=>call(who,"get","enquiries/"+id);
    const update=(data,v,who=a.owner,token)=>call(who,"post","enquiries/"+id+
      (["SCHEDULE","COMPLETE"].includes(data.action)?"/followups":"/activities"),data,v,token);
    const stage=(stage,reason="CONFIRMED")=>({action:"STAGE",stage,reason,note:""});
    const complete={action:"COMPLETE",note:"Reviewed internally"};
    await read(b.owner).expect(404);
    const initial=(await read().expect(200)).body;
    assert.equal(initial.summary.phoneAllowed,false);
    assert.equal(initial.budgetMinor,"129999");
    assert.equal((await list(a.owner,"&mine=true&due=true")).body.items[0].taskId,taskId);
    await update(stage("WON"),1).expect(409);
    await update({...stage("CONTACTED"),send:true},1).expect(400);
    await update(stage("CONTACTED"),1).expect(201);
    const scheduled={action:"SCHEDULE",assigneeId:delegate,dueAt,note:"Hand off"};
    const race=await Promise.all([update(scheduled,2),update(scheduled,2)]);
    assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
    assert.equal((await list(a.owner,"&mine=true&due=true")).body.items.length,0);
    assert.equal((await list(second,"&mine=true&due=true")).body.items[0].id,id);
    await update(complete,2).expect(409);
    await update(complete,3).expect(403);
    await update(complete,3,second).expect(201);
    assert.equal((await list(second,"&mine=true&due=true")).body.items.length,0);
    await update(stage("QUOTED"),4).expect(201);
    await update(stage("LOST","PRICE"),5).expect(201);
    assert.equal((await read()).body.summary.stage,"LOST");
    await update({...scheduled,action:"REOPEN"},6).expect(201);
    const reopened=(await read()).body;
    assert.equal(reopened.summary.taskId,taskId);
    assert.equal(reopened.summary.customerId,cid);
    assert.equal(reopened.summary.stage,"NEW");
    assert.equal((await db.query("SELECT * FROM customers")).rowCount,2);
    const image=await photo(),attachment={action:"NOTE",note:"Private photo",photo:image.toString("base64")};
    await update(attachment,7,b.owner).expect(404);
    await update({...attachment,photo:"YWJj"},7).expect(422);
    const scan=media.mediaPolicy.scan;
    media.mediaPolicy.scan=async()=>"rejected";
    await update(attachment,7).expect(422);
    media.mediaPolicy.scan=scan;
    const photoKey=randomUUID();
    await update(attachment,7,a.owner,photoKey).expect(201);
    await update(attachment,7,a.owner,photoKey).expect(201);
    const metadata=await sharp(Buffer.from((await read()).body.activities[0].photo,"base64")).metadata();
    assert.equal(metadata.format,"webp");assert.equal(metadata.exif,undefined);
    const phone=(await create({...body,channel:"PHONE"}).expect(201)).body;
    const phoneRead=async()=>(await call(a.owner,"get","enquiries/"+phone.id).expect(200)).body.summary;
    assert.equal((await phoneRead()).phoneAllowed,true);
    const withdrawn=profile("Shopper A");
    withdrawn.contacts[0].allowed=false;
    await call(a.owner,"put","customers/"+cid,withdrawn,1).expect(200);
    assert.equal((await phoneRead()).phoneAllowed,false);
    for(const c of [cid,keeper])await attest(db,a.tenant,c);
    const pair={sourceId:cid,targetId:keeper};
    const preview=(await call(a.owner,"post","customers/merge/preview",pair).expect(200)).body;
    await call(a.owner,"post","customers/merge",{...pair,sourceVersion:2,targetVersion:1,previewToken:preview.previewToken,
      reasonCode:"DUPLICATE_ENTRY",confirmed:true,corroborated:true}).expect(201);
    assert.equal((await list(a.owner,"&customerId="+keeper)).body.items.length,2);
    assert.equal((await read()).body.summary.customerId,cid);
    assert.equal((await read()).body.summary.canonicalId,keeper);
    await create({...body,customerId:keeper}).expect(409);
    await update(stage("CONTACTED"),8).expect(201);
    await update(stage("QUOTED"),9).expect(201);
    await update(stage("WON"),10).expect(201);
    await update({...scheduled,action:"REOPEN"},11).expect(409);
    const end=(await read()).body;
    assert.equal(end.summary.taskState,"COMPLETED");
    assert.equal(end.activities.length,11);
    const openForCustomer=()=>list(a.owner,"&customerId="+keeper+"&open=true").expect(200);
    assert.deepEqual((await openForCustomer()).body.items.map(item=>item.id),[phone.id]);
    await call(a.owner,"post","enquiries/"+phone.id+"/activities",stage("EXPIRED","NO_RESPONSE"),1).expect(201);
    assert.equal((await phoneRead()).taskState,"DISMISSED");
    assert.equal((await openForCustomer()).body.items.length,0);
    await call(a.owner,"post","enquiries/"+phone.id+"/activities",{...scheduled,action:"REOPEN"},2).expect(409);
    await assert.rejects(db.query("DELETE FROM enquiry_activities"),{code:"23514"});
    const start=performance.now();
    for(let i=0;i<20;i++)await create({...body,interest:"Other "+i,customerId:null}).expect(201);
    const page=(await list().expect(200)).body;
    assert.equal(page.items.length,20);
    assert.equal((await list(a.owner,"&cursor="+page.nextCursor).expect(200)).body.items.length,2);
    await list(a.owner,"&mine=true&cursor="+page.nextCursor).expect(400);
    t.diagnostic("20 creates and 3 paged requests "+Math.round(performance.now()-start)+" ms");
    const plan=(await db.query("EXPLAIN (ANALYZE,FORMAT JSON) SELECT id FROM enquiries WHERE tenant_id=$1 AND branch_id=$2 AND task_state='OPEN' AND assignee_id=$3 AND due_at<=now() ORDER BY due_at,id LIMIT 21",[a.tenant,allowed,a.membership])).rows[0]["QUERY PLAN"][0];
    t.diagnostic(plan.Plan.Plans[0]["Node Type"]+" "+plan["Execution Time"]+" ms");
    const events=await db.query("SELECT payload FROM outbox_events WHERE consumer='enquiry-verification'");
    assert.equal(events.rowCount,33);
    assert.doesNotMatch(JSON.stringify(events.rows),/Private|Shopper|assignee|00000 12345|0000012345|photo/);
    assert.equal((await db.query("SELECT * FROM stock_movements")).rowCount,0);
    const verifier=app.get(EnquiryVerification),[job]=await verifier.claim(1);
    await verifier.process({...job,generation:job.generation+1});
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[job.job]);
    const count=async()=>Number((await db.query("SELECT count(*) FROM inbox_dedupes WHERE consumer='enquiry-verification'")).rows[0].count);
    assert.equal(await count(),0);
    await withImportWorker(app,async(_,connection)=>{
      const stop=await startEnquiryVerification(verifier,connection,"enquiry-"+randomUUID(),randomBytes(32));
      try{for(let i=0;i<220 && await count()<33;i++)await setTimeout(100);}finally{await stop();}
    });
    await verifier.process(job);assert.equal(await count(),33);
  });
});
