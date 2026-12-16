import assert from "node:assert/strict";
import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { authority, until } from "../imports/fixtures.mjs";
import { client, commitFixture, createPreview, review, withCommitWorker } from "../import-commit/fixtures.mjs";
import { origin, seed, setup, hold, release } from "./fixture.mjs";

test("RES06-03 opening reversal respects hold history", {timeout:200000}, async () => {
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
        const line=sku=>[sku,locationId,"1","2000-01-01T00:00:00Z","0.05","USD"].join(",");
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
          [{variant_id:a.id,cost_minor:"5",currency:"USD"}]);
        assert.equal((await db.query("SELECT count(*) FROM fixture_opening_movements")).rows[0].count,"0");
        const reverse=({path,status})=>send("post",path+"/reverse",{match:status.version,body:{reasonCode:"IMPORT_ERROR",acknowledged:true}});
        const held=(await hold(a,a.add()).expect(201)).body.reservation;
        await reverse(first).expect(409);
        await release(a,held.id).expect(200);
        await reverse(first).expect(409);
        assert.equal((await a.read()).body.items[0].available,"1");
      } finally { await stop(); }
    });
  });
});
