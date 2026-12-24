import {test} from "node:test";
import assert from "node:assert/strict";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {setup,seed} from "./fixture.mjs";

test("P3 two owners draft, check, print, release quantities and reopen history",{timeout:200000},async t=>{
  await withWorkspaceBrowser(t,{...setup(),path:"/workspaces/purchase-orders",
    flags:{BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1",BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI:"1"}},
  async(f,open)=>{
    const {owner,checker,branches,variantId,draft}=await seed(f);
    let page=await open(owner);
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const select=(name,value)=>page.getByRole("combobox",{name,exact:true}).selectOption(value);
    const snap=async(name,width)=>{
      await page.setViewportSize({width,height:910});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/po-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name);
    };
    const configure=async()=>{
      page.setDefaultTimeout(12000);
      await page.emulateMedia({reducedMotion:"reduce"});
      page.on("dialog",d=>d.accept());
    };
    try {
      await configure();
      await page.getByText(/No purchase orders yet/).waitFor();
      await button("New order").focus();
      await page.keyboard.press("Enter");
      await select("Branch",branches[0]);
      await select("Supplier",draft.supplierId);
      await field("Expected delivery").fill("2027-01-15");
      await field("Shipping instructions").fill("Deliver to West");
      await page.keyboard.press("Tab");
      const charge=field("Shipping charge (INR)");
      assert.ok(await charge.evaluate(el=>el.matches(":focus-visible") && globalThis.getComputedStyle(el).outlineStyle!=="none"));
      await charge.fill("0.30");
      await select("Add stock item",variantId);
      await field("Quantity (EA)").fill("10");
      await field("Unit cost").fill("1.00");
      await field("Quoted line tax").fill("0.20");
      await field("Tax reference").fill("Supplier quote");
      await snap("draft",1440);
      await snap("draft-mobile",320);
      await page.route("**/api/v1/purchase-orders",async route=>{
        const response=await route.fetch();
        assert.equal(response.status(),201);
        await route.abort();
      },{times:1});
      await button("Save draft").click();
      await button("Retry save").click();
      await page.getByText(/Approval requires a different/).waitFor();
      assert.ok(await button("Approve order").isDisabled());
      assert.equal((await f.db.query("SELECT id FROM purchase_orders")).rowCount,1);
      await snap("maker",390);
      const maker=page;
      page=await open(checker);
      await configure();
      await button("Open PO-1").waitFor();
      await snap("directory",1440);
      await button("Open PO-1").click();
      await page.getByText(/Quoted total · INR 10.50/).waitFor();
      await snap("review",820);
      await button("Approve order").click();
      await button("Close quantities").waitFor();
      await snap("approved",1440);
      await page.emulateMedia({media:"print"});
      await page.getByText("Tenant A",{exact:true}).filter({visible:true}).first().waitFor();
      assert.ok(await page.getByText(/Original order total/).isVisible());
      assert.ok(await button("Close quantities").isHidden());
      await snap("print",820);
      await page.emulateMedia({media:"screen"});
      await button("Close quantities").click();
      await page.getByLabel(/Close BOX/).fill("4");
      await field("Reason").fill("Supplier has six available");
      await button("Close entered quantities").click();
      await page.getByText("Partially closed",{exact:true}).first().waitFor();
      await page.getByText("6 EA",{exact:false}).first().waitFor();
      await snap("partial",390);
      await button("Close quantities").click();
      await field("Reason").fill("Order withdrawn");
      await button("Close all remaining").click();
      await button("Version 4").waitFor();
      await button("Version 2").click();
      await page.getByText(/Earlier version/).waitFor();
      assert.equal(await button("Close quantities").count(),0);
      await button("Current order").click();
      await page.getByText("Closed",{exact:true}).waitFor();
      await button("All orders").click();
      await button("New order").click();
      await select("Branch",branches[0]);
      await select("Supplier",draft.supplierId);
      await field("Expected delivery").fill("2027-02-15");
      await field("Shipping instructions").fill("Gate 2");
      await select("Add stock item",variantId);
      await field("Unit cost").fill("2.50");
      await button("Save draft").click();
      await button("Approve order").click();
      await button("Close quantities").waitFor();
      await button("Revise").click();
      assert.equal(await field("Unit cost").inputValue(),"2.50");
      await field("Shipping instructions").fill("Gate 3");
      await field("Reason for revision").fill("Gate change");
      await button("Save revision").click();
      await button("Version 3").waitFor();
      await button("Cancel order").click();
      await field("Reason").fill("Order withdrawn");
      await button("Confirm cancellation").click();
      await page.getByText("Cancelled",{exact:true}).first().waitFor();
      await maker.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");channel.close();
      });
      await maker.getByText(/Workspace changed/).waitFor();
      assert.equal(await maker.getByText(/Quoted total/).count(),0);
    } catch(error) {
      t.diagnostic((await page.locator("body").innerText()).slice(-900));
      throw error;
    }
  });
});
