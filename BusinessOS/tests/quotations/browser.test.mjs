import {test} from "node:test";
import assert from "node:assert/strict";
import {URL} from "node:url";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {options,prepare} from "./fixture.mjs";

test("QT4 customer to accepted revision and recoverable conversion",{timeout:260000},async t=>{
  const config=options();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/quotations",flags:{
    BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_QUOTATIONS_FIXTURE_UI:"1",BUSINESSOS_CUSTOMERS_FIXTURE_UI:"1",
  }},async(f,open)=>{
    const start=await open(await f.session());
    const {a,draft}=await prepare(f,config,new URL(start.url()).origin);
    await start.close();
    await a.post().expect(201);
    const page=await open(a.session);
    await page.emulateMedia({reducedMotion:"reduce"});
    page.setDefaultTimeout(16000);
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    async function snap(name,width){
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/quotation-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    }
    try{
      await page.getByText(/No quotations here yet/).waitFor();
      await page.getByRole("combobox",{name:"Branch",exact:true}).selectOption(draft.branchId);
      await page.waitForFunction(id=>globalThis.document.querySelector("main select")?.value===id,draft.branchId);
      await button("New quotation").focus();
      await page.keyboard.press("Enter");
      await field("Find customer").fill("Sample Shopper");
      await page.keyboard.press("Tab");
      assert.ok(await button("Search customers").evaluate(el=>el.matches(":focus-visible")&&
        (globalThis.getComputedStyle(el).outlineStyle!=="none" || globalThis.getComputedStyle(el).boxShadow!=="none")));
      await button("Search customers").click();
      await button("Use Sample Shopper").click();
      await page.getByRole("combobox",{name:"Available items",exact:true}).selectOption(a.id);
      await field("BOWL quantity").fill("1.25");
      await field("Valid until").fill("2035-01-01T10:00");
      await field("Requested deposit (INR, optional)").fill("1.00");
      await snap("create",320);
      await button("Save draft").click();
      await button("Record acceptance").waitFor();
      await snap("draft",1366);
      await button("Revise").click();
      await field("Valid until").fill("2035-02-02T11:00");
      await button("Save revision").click();
      await page.getByRole("heading",{name:"Sample Shopper · Revision 2"}).waitFor();
      await button("Record acceptance").click();
      await button("Confirm customer acceptance").click();
      await button("Convert to order").waitFor();
      await snap("accepted",820);
      await page.route("**/api/v1/quotations/*/convert",async route=>{
        const response=await route.fetch();assert.equal(response.status(),201);await route.abort();
      },{times:1});
      await button("Convert to order").click();
      await button("Confirm draft command").click();
      await button("Retry save").click();
      await page.getByText(/Order creation is pending/).waitFor();
      assert.equal((await f.db.query("SELECT * FROM quotation_actions WHERE command_id IS NOT NULL")).rowCount,1);
      await page.locator("summary").filter({hasText:"Revision 2 · Accepted"}).click();
      await snap("history",1366);
      await snap("mobile",320);
      await button("All quotations").click();
      await page.getByRole("button",{name:/Open QT-/}).waitFor();
      await snap("list",1366);
      await page.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");channel.close();
      });
      await page.getByText("Workspace changed. Refresh quotations.").waitFor();
      assert.equal(await page.getByText("Sample Shopper",{exact:true}).count(),0);
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1100));throw error;
    }
  });
});
