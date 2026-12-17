import assert from "node:assert/strict";
import {test} from "node:test";
import process from "node:process";
import {resolve} from "node:path";
import {URL} from "node:url";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {seed,setup} from "./fixture.mjs";

test("RES06-07 staff race, Owner status, keyboard release, retry and responsive reflow",{timeout:250000},async t=>{
  const config=setup();
  const flags={BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_RESERVATIONS_FIXTURE_UI:"1"};
  await withWorkspaceBrowser(t,{path:"/workspaces/inventory/reservations",flags,...config},async(fixture,open)=>{
    const start=await open(await fixture.session());
    const a=await seed(fixture,config,"Tenant A",new URL(start.url()).origin);
    await a.post({variantId:a.second,quantity:"1"}).expect(201);
    const staff=[await a.staff(),await a.staff()];
    const keys=staff.map(m=>a.add([m],{variantId:a.second}));
    const pages=await Promise.all(staff.map(m=>open(m.session)));
    const button=(p,name)=>p.getByRole("button",{name,exact:true});
    const title=(p,name)=>p.getByRole("heading",{name,exact:true});
    const confirm=async(p,name,accept=true)=>{
      const action=button(p,name);
      await action.click({trial:true});
      await action.focus();
      assert.ok(await action.evaluate(e=>e.matches(":focus")));
      await Promise.all([p.waitForEvent("dialog").then(d=>accept?d.accept():d.dismiss()),action.press("Enter")]);
    };
    for(const p of pages){
      p.setDefaultTimeout(12000);
      await p.emulateMedia({reducedMotion:"reduce"});
      p.on("pageerror",error=>t.diagnostic(error.message));
      await button(p,"Hold stock").waitFor();
      assert.equal(await p.getByLabel("Quantity (EA)").inputValue(),"1");
    }
    await confirm(pages[0],"Hold stock",false);
    assert.equal((await fixture.db.query("SELECT count(*) FROM reservations")).rows[0].count,"0");
    const begin=Date.now();
    const results=await Promise.all(pages.map(async p=>{
      const [response]=await Promise.all([
        p.waitForResponse(r=>r.url().endsWith("/inventory/reservations") && r.request().method()==="POST"),
        confirm(p,"Hold stock")]);
      return response.status();
    }));
    assert.deepEqual([...results].sort(),[201,409]);
    const index=results.indexOf(201), page=pages[index], loser=pages[1-index];
    await title(page,"Active hold").waitFor();
    await loser.getByRole("alert").filter({hasText:"no longer available"}).waitFor();
    assert.ok(!(await loser.locator("main").innerText()).includes(keys[index]));
    t.diagnostic("Two keyboard confirmations to visible results "+(Date.now()-begin)+" ms");
    const owner=await open(a.session);
    await owner.getByRole("combobox").selectOption(keys[index]);
    await title(owner,"Active hold").waitFor();
    for(const width of [1920,1440,1280,768,430,390,320]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),"Reflow "+width);
      if(process.env.M0306_EVIDENCE_DIR && [1440,768,390].includes(width))
        await page.screenshot({path:resolve(process.env.M0306_EVIDENCE_DIR,"reservations-"+width+".png"),fullPage:true});
    }
    await button(page,"View hold").click();
    await button(page,"Release hold").waitFor();
    if (process.env.M0306_EVIDENCE_DIR) {
      await page.setViewportSize({width:1440,height:960});
      await page.screenshot({path:resolve(process.env.M0306_EVIDENCE_DIR,"hold-details-1440.png")});
      await page.setViewportSize({width:320,height:900});
    }
    await page.context().setOffline(true);
    await page.getByText(/Offline[.]/).waitFor();
    assert.ok(await button(page,"Release hold").isDisabled());
    await page.context().setOffline(false);
    await page.route("**/inventory/reservations/*/release",async route=>{await route.fetch();await route.abort();},{times:1});
    await button(page,"Release hold").click({trial:true});
    await button(page,"Release hold").press("Enter");
    const confirmation=page.getByRole("dialog",{name:"Release this hold?"});
    await button(confirmation,"Release hold").click({trial:true});
    if (process.env.M0306_EVIDENCE_DIR) {
      await page.screenshot({path:resolve(process.env.M0306_EVIDENCE_DIR,"release-confirmation-320.png")});
    }
    await button(confirmation,"Release hold").press("Enter");
    await button(page,"Retry same request").click();
    await title(page,"Released hold").waitFor();
    await button(loser,"Refresh stock").click();
    await button(loser,"Hold stock").click({trial:true});
    await loser.route("**/inventory/availability*",route=>route.abort(),{times:1});
    await confirm(loser,"Hold stock");
    await loser.getByText(/Stock view is stale/).waitFor();
    await loser.getByText(/Confirmed receipt/).waitFor();
    await button(loser,"Refresh stock").click();
    await title(loser,"Active hold").waitFor();
    await button(loser,"View hold").click();
    await button(loser,"Release hold").click();
    await button(loser,"Release hold").click();
    await title(loser,"Released hold").waitFor();
    assert.equal((await fixture.db.query("SELECT count(*) FROM reservation_commands")).rows[0].count,"4");
    t.diagnostic("3 sessions, 7 viewport widths, 1 cancellation, 1 conflict, 1 lost response, 1 stale refresh.");
  });
});
