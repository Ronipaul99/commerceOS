import {test} from "node:test";
import assert from "node:assert/strict";
import {URL} from "node:url";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {options,prepare} from "./fixture.mjs";

test("LS4 live entry, lost hold response and session report",{timeout:260000},async t=>{
  const config=options();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/social-sessions",flags:{
    BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_SOCIAL_SESSIONS_FIXTURE_UI:"1",BUSINESSOS_CUSTOMERS_FIXTURE_UI:"1",
  }},async(f,open)=>{
    const start=await open(await f.session());
    const {a,start:sale,queue}=await prepare(f,config,new URL(start.url()).origin);
    await start.close();
    const page=await open(a.session);
    await page.emulateMedia({reducedMotion:"reduce"});
    page.setDefaultTimeout(16000);
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    async function snap(name,width){
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/social-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    }
    try{
      await page.getByText(/No sessions yet/).waitFor();
      const combo=name=>page.getByRole("combobox",{name,exact:true});
      await combo("Branch").selectOption(sale.branchId);
      await page.waitForFunction(id=>globalThis.document.querySelector("main select")?.value===id,sale.branchId);
      await button("Start session").focus();
      await page.keyboard.press("Enter");
      await field("Session reference").fill(sale.reference);
      await combo("Channel").selectOption(sale.channel);
      await field("Session link (optional)").fill(sale.link);
      await snap("start",320);
      await button("Go live").click();
      await combo("Product").selectOption(queue.variantId);
      await combo("Assign to").selectOption(queue.assigneeId);
      await button("Queue product").click();
      await field("Find customer").fill("Sample Shopper");
      await page.keyboard.press("Tab");
      assert.ok(await button("Search customers").evaluate(el=>el.matches(":focus-visible")&&
        (globalThis.getComputedStyle(el).outlineStyle!=="none" || globalThis.getComputedStyle(el).boxShadow!=="none")));
      await button("Search customers").click();
      await button("Use Sample Shopper").click();
      assert.equal(await combo("Credit to").inputValue(),queue.assigneeId);
      await field("Internal note (optional)").fill("Private request");
      await snap("entry",1366);
      await snap("phone",320);
      await page.route("**/api/v1/social-sessions/*/bookings",async route=>{
        const response=await route.fetch();assert.equal(response.status(),201);await route.abort();
      },{times:1});
      await button("Place hold").click();
      await button("Retry save").click();
      await page.getByText(/Internal note · Private request/).waitFor();
      assert.equal((await f.db.query("SELECT * FROM social_session_actions WHERE reservation_id IS NOT NULL")).rowCount,1);
      await page.locator("summary").filter({hasText:"1 active · 1 total"}).click();
      await page.getByText(/Session link · https/).waitFor();
      await snap("held",820);
      await button("Close session").click();
      await button("Confirm close").click();
      await page.getByRole("heading",{name:"Session report"}).waitFor();
      assert.equal(await button("Place hold").count(),0);
      await snap("report",1366);
      await button("All sessions").click();
      await button("Open "+sale.reference).click();
      await page.getByText(/Internal note · Private request/).waitFor();
      await snap("closed",320);
      await page.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");channel.close();
      });
      await page.getByText("Workspace changed. Refresh sessions.").waitFor();
      assert.equal(await page.getByText(/Private request/).count(),0);
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1100));throw error;
    }
  });
});
