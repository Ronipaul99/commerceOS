import assert from "node:assert/strict";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { authority, until } from "../imports/fixtures.mjs";
import { client, commitFixture, createPreview, review, withCommitWorker } from "../import-commit/fixtures.mjs";
import { origin, seed, setup } from "./fixture.mjs";

test("INV05-06 selected rows post once and reverse only unused inventory", {timeout:200000}, async () => {
  const config=setup(), imports=commitFixture();
  await withWorkspaceFixture({origin,...config,...imports.options},async fixture=>{
    const {app,db}=fixture;
    const a=await seed(fixture,config,"Tenant A");
    const {branchId,locationId}=a.position;
    const send=client(app,a.session,origin);
    imports.authorities.set(a.tenantId,authority({branchLocations:new Map([[branchId,new Set([locationId])]])}));
    await withCommitWorker(app,async (service,startWorker)=>{
      const stop=await startWorker();
      try {
        const header=["sku","locationRef","quantity","effectiveAt","unitCost","currency"];
        const line=sku=>[sku,locationId,"1","2000-01-01T00:00:00Z","0.05","INR"].join(",");
        async function submit(sku,change=()=>{}) {
          const source=await createPreview(send,[line(sku),line("BAD")],header,"OPENING_STOCK",branchId);
          const selection=await review(send,source,"ELIGIBLE_ROWS_ONLY");
          assert.equal(selection.request.body.excludedCount,1);
          change();
          const {body}=await send("post",selection.path,selection.request).expect(202);
          const path="import-commits/"+body.commitId;
          const status=await until(()=>send("get",path),["COMMITTED_WITH_EXCLUSIONS","FAILED_NEEDS_REVIEW","FAILED_RETRYABLE"]);
          return {path,status,id:body.commitId};
        }
        const first=await submit("BOWL");
        assert.equal(first.status.status,"COMMITTED_WITH_EXCLUSIONS",JSON.stringify(first.status));
        await service.process({tenant:a.tenantId,job:first.id,generation:1});
        assert.deepEqual((await db.query("SELECT variant_id,cost_minor,currency FROM stock_movements WHERE import_id=$1",[first.id])).rows,
          [{variant_id:a.id,cost_minor:"5",currency:"INR"}]);
        assert.equal((await db.query("SELECT count(*) FROM fixture_opening_movements")).rows[0].count,"0");
        const reverse=({path,status})=>send("post",path+"/reverse",{match:status.version,body:{reasonCode:"IMPORT_ERROR",acknowledged:true}});
        await reverse(first).expect(200);
        assert.equal((await a.read()).body.items[0].available,"0");
        const changed=await submit("BOWL-L",()=>config.units.set(a.tenantId+a.second,{unit:"PC",scale:0}));
        assert.equal(changed.status.status,"FAILED_NEEDS_REVIEW");
        const last=await submit("BOWL-L");
        assert.equal(last.status.status,"COMMITTED_WITH_EXCLUSIONS");
        await a.post({operation:"ISSUE",variantId:a.second,quantity:"1",expectedVersion:1}).expect(201);
        await reverse(last).expect(409);
      } finally { await stop(); }
    });
  });
});
