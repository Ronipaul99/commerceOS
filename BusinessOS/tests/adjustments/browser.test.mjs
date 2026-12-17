import assert from "node:assert/strict";
import {test} from "node:test";
import process from "node:process";
import {resolve} from "node:path";
import {URL} from "node:url";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {seed,setup} from "./fixture.mjs";

test("ADJ07-08 owner and manager review, retry and responsive reflow",{timeout:250000},async t=>{
  const config=setup();
  const flags={BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_ADJUSTMENTS_FIXTURE_UI:"1"};
  await withWorkspaceBrowser(t,{path:"/workspaces/inventory/adjustments",flags,...config},async(fixture,open)=>{
    const start=await open(await fixture.session());
    const a=await seed(fixture,config,"Tenant A",new URL(start.url()).origin);
    await a.post({quantity:"5"}).expect(201);
    const owner=await open(a.session);
    const button=(p,name)=>p.getByRole("button",{name,exact:true});
    const title=(p,name)=>p.getByRole("heading",{name,exact:true});
    const confirm=async(p,name,accept=true)=>{
      const action=button(p,name);
      await action.click({trial:true});
      await action.focus();
      assert.ok(await action.evaluate(e=>e.matches(":focus")));
      await Promise.all([p.waitForEvent("dialog").then(d=>accept?d.accept():d.dismiss()),action.press("Enter")]);
    };
    const errors=[];
    const prepare=async page=>{
      page.setDefaultTimeout(13000);
      page.on("pageerror",e=>errors.push(e.message));
      await page.emulateMedia({reducedMotion:"reduce"});
    };
    await prepare(owner);
    await button(owner,"New adjustment").click();
    await owner.getByLabel("Quantity (KG)").fill("1");
    await owner.getByLabel("Incident reference").fill("SHELF-1");
    if (process.env.M0307_EVIDENCE_DIR) {
      await owner.setViewportSize({width:1440,height:960});
      await owner.screenshot({path:resolve(process.env.M0307_EVIDENCE_DIR,"report-damage-1440.png")});
    }
    await confirm(owner,"Request review",false);
    assert.equal((await fixture.db.query("SELECT count(*) FROM adjustments")).rows[0].count,"0");
    const started=Date.now();
    await confirm(owner,"Request review");
    await title(owner,"Awaiting review").waitFor();
    const value=async (field,amount)=>owner.locator("dl div").filter({hasText:field}).getByText(amount+" KG",{exact:true}).waitFor();
    await value("Pending damage",1);
    await value("Available",4);
    assert.equal(await button(owner,"Approve and post").count(),0);
    t.diagnostic("Owner confirmation to visible result "+(Date.now()-started)+" ms");
    const page=await open(a.manager);
    const forbidden=[];
    page.on("request",r=>{if(/inventory\/(adjustment-positions|adjustment-sources|quarantine|adjustment-journal)/.test(r.url()))forbidden.push(r.url());});
    await prepare(page);
    await title(page,"Awaiting review").waitFor();
    assert.equal(await button(page,"Request review").count(),0);
    for(const target of [owner,page]){
      for(const width of [1920,1440,1280,768,430,390,320]){
        await target.setViewportSize({width,height:900});
        assert.ok(await target.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),"Reflow "+width);
        if(process.env.M0307_EVIDENCE_DIR && [1440,768,390].includes(width))
          await target.screenshot({path:resolve(process.env.M0307_EVIDENCE_DIR,(target===owner?"owner-":"manager-")+width+".png")});
      }
    }
    await page.context().setOffline(true);
    await page.getByText(/Offline[.]/).waitFor();
    assert.ok(await button(page,"Approve and post").isDisabled());
    await page.context().setOffline(false);
    await button(page,"Approve and post").click({trial:true});
    await a.post({quantity:"1",expectedVersion:1,reference:"MORE"}).expect(201);
    await confirm(page,"Approve and post");
    await page.getByRole("alert").filter({hasText:"Stock or review details changed"}).waitFor();
    await button(page,"Refresh stock").click();
    await page.route("**/inventory/adjustment-requests/*/approve",async route=>{await route.fetch();await route.abort();},{times:1});
    await confirm(page,"Approve and post");
    await button(page,"Retry same request").click();
    await title(page,"Posted").waitFor();
    await owner.route("**/inventory/adjustment-positions*",route=>route.abort(),{times:1});
    await button(owner,"Refresh stock").click();
    await owner.getByText(/Stock view is stale/).waitFor();
    assert.ok(await owner.locator("button").filter({hasText:"New adjustment"}).first().isDisabled());
    await button(owner,"Refresh stock").click();
    await title(owner,"Posted").waitFor();
    await value("Quarantined",1);
    await value("Pending damage",0);
    await value("Available",5);
    assert.equal((await fixture.db.query("SELECT count(*) FROM adjustment_commands")).rows[0].count,"2");
    await owner.setViewportSize({width:1440,height:900});
    await owner.keyboard.press("Escape");
    await button(owner,"SHELF-1").click();
    await owner.locator("#review:focus").waitFor();
    await fixture.db.query("UPDATE role_assignments SET expires_at=now() WHERE membership_id=$1",[a.member]);
    await button(page,"Refresh stock").click();
    await page.getByRole("alert").filter({hasText:"Access or workspace changed"}).waitFor();
    assert.equal(await page.getByText(/SHELF-1/).count(),0);
    assert.deepEqual(forbidden,[]);
    assert.deepEqual(errors,[]);
    t.diagnostic("Owner and manager, 7 widths each, keyboard cancellation and posting, offline, stale decision, lost response, failed refresh.");
  });
});
