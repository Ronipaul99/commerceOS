import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {withWorkspaceBrowser,seedBrowserMember} from "../workspaces/browser-fixture.mjs";
import {merchant} from "../suppliers/fixture.mjs";

test("EN4 customer handoff, board, owner action, lost and reopen",{timeout:240000},async t=>{
  await withWorkspaceBrowser(t,{
    path:"/workspaces/customers",flags:{BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_CUSTOMERS_FIXTURE_UI:"1",
      BUSINESSOS_ENQUIRIES_FIXTURE_UI:"1"},customerPolicy:()=>true,enquiryPolicy:()=>true,
  },async(f,open)=>{
    await f.db.query(await readFile("scripts/local/local-outbox-fixture.sql","utf8"));
    const {owner,tenant}=await merchant(f,"Tenant A");
    const colleague=await f.session();
    const other=await seedBrowserMember(f,tenant,colleague,"OWNER");
    const page=await open(owner);
    page.setDefaultTimeout(18000);
    await page.emulateMedia({reducedMotion:"reduce"});
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const select=name=>page.getByRole("combobox",{name,exact:true});
    const heading=name=>page.getByRole("heading",{name,exact:true});
    async function snap(name,width){
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/enquiry-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    }
    async function change(stage){
      await select("Activity").selectOption("STAGE");
      await select("Next stage").selectOption(stage);
      if(stage==="LOST")await select("Loss reason").selectOption("PRICE");
      await button("Save activity").click();
      await page.getByText("Stage · "+stage[0]+stage.slice(1).toLowerCase(),{exact:true}).first().waitFor();
    }
    try{
      await button("New customer").click();
      await field("Customer name").fill("Sample Shopper");
      await button("Save customer").click();
      await page.getByText("No open follow-up").waitFor();
      const customerPage=page.url();
      await page.getByRole("link",{name:"View enquiries"}).click();
      await page.getByText("No enquiries match this view.").waitFor();
      await button("Add enquiry").focus();
      await page.keyboard.press("Enter");
      await heading("New enquiry").waitFor();
      await field("Product interest").fill("Blue bag");
      await page.keyboard.press("Tab");
      assert.ok(await select("Inbound channel").evaluate(el=>el.matches(":focus-visible") &&
        (globalThis.getComputedStyle(el).outlineStyle!=="none" || globalThis.getComputedStyle(el).boxShadow!=="none")));
      await select("Inbound channel").selectOption("INSTAGRAM");
      await select("Priority").selectOption("HIGH");
      await field("Budget (INR, optional)").fill("1299.99");
      await field("Due date and time").fill("2025-01-02T09:00");
      await field("Conversation note").fill("Asked about availability");
      await snap("create",320);
      await page.route("**/api/v1/enquiries",async route=>{
        const response=await route.fetch();assert.equal(response.status(),201);
        await route.abort();
      },{times:1});
      await button("Save enquiry").click();
      await button("Retry save").click();
      await heading("Activity history").waitFor();
      assert.equal((await f.db.query("SELECT * FROM enquiries")).rowCount,1);
      await page.getByText(/Internal review only/).waitFor();
      await snap("overdue",820);
      await change("CONTACTED");
      await select("Activity").selectOption("SCHEDULE");
      await select("Follow-up owner").selectOption(other);
      await button("Save activity").click();
      await page.getByText("Schedule · Contacted",{exact:true}).waitFor();
      await button("All enquiries").click();
      await button("Overdue follow-ups").click();
      await button("Show all enquiries").waitFor();
      await select("Assignment").selectOption("mine");
      await page.getByText("No overdue follow-ups.").waitFor();
      await select("Assignment").selectOption("all");
      await button("Open Blue bag").waitFor();
      await button("Board").click();
      await heading("Contacted").waitFor();
      await snap("board",1366);
      await snap("mobile-board",320);
      await button("List").click();
      await heading("Enquiry list").waitFor();
      await snap("list",1366);
      await button("Open Blue bag").click();
      await change("QUOTED");
      await change("LOST");
      await field("Due date and time").fill("2025-01-03T10:00");
      await button("Reopen enquiry").click();
      await page.getByText("Reopen · New",{exact:true}).waitFor();
      assert.equal((await f.db.query("SELECT * FROM customers")).rowCount,1);
      await snap("history",1366);
      await button("All enquiries").click();
      await button("Add enquiry").click();
      await field("Product interest").fill("BLUE BAG");
      await select("Inbound channel").selectOption("INSTAGRAM");
      await field("Due date and time").fill("2025-01-03T10:00");
      await button("Save enquiry").click();
      await page.getByText(/An open enquiry already covers/).waitFor();
      assert.equal(await field("Product interest").inputValue(),"BLUE BAG");
      assert.ok(await field("Product interest").isEnabled());
      assert.equal((await f.db.query("SELECT * FROM enquiries")).rowCount,1);
      page.once("dialog",dialog=>dialog.accept());
      await button("Cancel").click();
      await button("Open Blue bag").waitFor();
      await page.goto(customerPage,{waitUntil:"domcontentloaded"});
      await button("View Sample Shopper").click();
      await page.getByText("Overdue review",{exact:true}).waitFor();
      await page.getByRole("link",{name:"View enquiries"}).click();
      await button("Open Blue bag").click();
      await heading("Activity history").waitFor();
      await page.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");channel.close();
      });
      await page.getByText("Workspace changed. Refresh enquiries.").waitFor();
      assert.equal(await heading("Activity history").count(),0);
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1200));throw error;
    }
  });
});
