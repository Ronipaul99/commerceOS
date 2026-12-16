import assert from "node:assert/strict";
import { resolve } from "node:path";
import { URL } from "node:url";
import { test } from "node:test";
import process from "node:process";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { setup,seed } from "./fixture.mjs";

test("SM10-06 Owner threshold and branch investigation",{timeout:240000},async t=>{
  const config=setup();
  const flags={BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_STOCK_MONITOR_FIXTURE_UI:"1"};
  await withWorkspaceBrowser(t,{path:"/workspaces/inventory/monitor",flags,...config},async(fixture,open)=>{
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
        if(process.env.M0310_EVIDENCE_DIR && [1440,768,390].includes(width))
          await page.screenshot({path:resolve(process.env.M0310_EVIDENCE_DIR,role+"-"+width+".png"),fullPage:true});
      }
    };
    const owner=await setupPage(a.session);
    await title(owner,"Low stock").waitFor();
    await button(owner,"Reorder points").click();
    const input=owner.getByLabel("Reorder point for BOWL",{exact:true});
    await input.fill("-1");
    await input.press("Enter");
    await owner.getByText(/Enter zero or a positive quantity/).waitFor();
    assert.ok(await input.evaluate(el=>el.matches(":focus")));
    await input.fill("10");
    await owner.route("**/inventory/stock-thresholds",async route=>{await route.fetch();await route.abort();},{times:1});
    await input.press("Enter");
    await button(owner,"Retry same request").click();
    await owner.getByText("Reorder point saved.",{exact:true}).waitFor();
    await capture(owner,"settings");
    const startTime=Date.now();
    await button(owner,"Low stock").click();
    await title(owner,"BOWL / KG").waitFor();
    t.diagnostic("Low stock selection to rendered item "+(Date.now()-startTime)+" ms");
    await capture(owner,"low");
    await a.corrupt(11);
    await a.run();
    const operator=await setupPage(a.manager);
    await button(operator,"Investigations").click();
    await button(operator,"Start investigation").click();
    await operator.getByText("Under investigation",{exact:true}).waitFor();
    await operator.getByText("The balance differs from the movement total.",{exact:false}).waitFor();
    await capture(operator,"investigation");
    await operator.context().setOffline(true);
    await operator.getByText(/Offline[.]/).waitFor();
    assert.ok(await button(operator,"Recheck stock").isDisabled());
    await operator.context().setOffline(false);
    await confirm(operator,"Recheck stock");
    await operator.getByText(/Mismatch remains/).waitFor();
    await a.corrupt(10);
    await confirm(operator,"Recheck stock");
    await operator.getByText("No open discrepancies.",{exact:true}).waitFor();
    await button(operator,"Reorder points").click();
    await operator.getByText("Only an authorized Owner can change reorder points.").waitFor();
    assert.equal(await button(operator,"Save point").count(),0);
    assert.deepEqual(errors,[]);
  });
});
