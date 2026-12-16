import assert from "node:assert/strict";
import { resolve } from "node:path";
import { URL } from "node:url";
import { test } from "node:test";
import process from "node:process";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { setup,seed } from "./fixture.mjs";

test("TR09-07 Owner request, review, pick, dispatch and split delivery",{timeout:240000},async t=>{
  const config=setup();
  const flags={BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_TRANSFERS_FIXTURE_UI:"1"};
  await withWorkspaceBrowser(t,{path:"/workspaces/inventory/transfers",flags,...config},async(fixture,open)=>{
    const start=await open(await fixture.session());
    const a=await seed(fixture,config,"Tenant B",new URL(start.url()).origin);
    await a.post({quantity:"10"}).expect(201);
    const errors=[];
    const setupPage=async actor=>{
      const page=await open(actor);
      page.setDefaultTimeout(14000);
      page.on("pageerror",error=>errors.push(error.message));
      await page.emulateMedia({reducedMotion:"reduce"});
      return page;
    };
    const button=(page,name)=>page.getByRole("button",{name,exact:true});
    const title=(page,name)=>page.getByRole("heading",{name,exact:true});
    const confirm=async(page,name,accept=true)=>{
      const action=button(page,name);
      await action.click({trial:true});
      await action.focus();
      assert.ok(await action.evaluate(el=>el.matches(":focus")));
      await Promise.all([page.waitForEvent("dialog").then(d=>accept?d.accept():d.dismiss()),action.press("Enter")]);
    };
    const capture=async(page,role)=>{
      for(const width of [1920,1440,1280,768,430,390,320]){
        await page.setViewportSize({width,height:900});
        assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),"Reflow "+width+" "+role);
        if(process.env.M0309_EVIDENCE_DIR && [1440,768,390].includes(width))
          await page.screenshot({path:resolve(process.env.M0309_EVIDENCE_DIR,role+"-"+width+".png"),fullPage:true});
      }
    };
    const owner=await setupPage(a.session);
    await button(owner,"New transfer").click();
    await owner.getByLabel("BOWL quantity (KG)",{exact:true}).fill("5");
    await capture(owner,"request");
    const startTime=Date.now();
    await confirm(owner,"Request transfer");
    await title(owner,"Awaiting approval").waitFor();
    t.diagnostic("Request to visible confirmation "+(Date.now()-startTime)+" ms");
    const reviewer=await setupPage(a.manager);
    await button(reviewer,"Open transfer").click();
    await confirm(reviewer,"Approve transfer");
    await title(reviewer,"Ready to pick").waitFor();
    const picker=await setupPage(a.picker.session);
    await button(picker,"Open transfer").click();
    await confirm(picker,"Confirm pick");
    await title(picker,"Ready to dispatch").waitFor();
    await confirm(picker,"Dispatch stock");
    await title(picker,"In transit").waitFor();
    await capture(picker,"transit");
    const receiver=await setupPage(a.receiver.session);
    await button(receiver,"Open transfer").click();
    const receipt=async(ref,qty,damage)=>{
      await receiver.getByLabel("Delivery reference").fill(ref);
      await receiver.getByLabel("Accepted BOWL").fill(qty);
      await receiver.getByLabel("Damaged BOWL").fill(damage);
      await confirm(receiver,"Record receipt");
    };
    await button(receiver,"Record receipt").click({trial:true});
    await receiver.context().setOffline(true);
    await receiver.getByText(/Offline[.]/).waitFor();
    assert.ok(await button(receiver,"Record receipt").isDisabled());
    await receiver.context().setOffline(false);
    await button(receiver,"Record receipt").click({trial:true});
    await receiver.route("**/stock-transfers/*/receive",async route=>{await route.fetch();await route.abort();},{times:1});
    await receipt("D1","3","0");
    await button(receiver,"Retry same request").click();
    await receiver.getByText("Version 5",{exact:false}).waitFor();
    await capture(receiver,"partial");
    await receipt("D2","1","1");
    await title(receiver,"Needs review").waitFor();
    await button(reviewer,"Refresh transfers").click();
    await title(reviewer,"Needs review").waitFor();
    await capture(reviewer,"review");
    await confirm(reviewer,"Resolve discrepancy");
    await title(reviewer,"Received").waitFor();
    await button(owner,"Refresh transfers").click();
    await title(owner,"Received").waitFor();
    await owner.getByText("Transfer history",{exact:true}).click();
    assert.equal(await owner.getByRole("link",{name:"View movement"}).count(),3);
    await owner.getByRole("link",{name:"View movement"}).last().click();
    await owner.getByText("Transfer out -5 KG / Balance 5",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
  });
});
