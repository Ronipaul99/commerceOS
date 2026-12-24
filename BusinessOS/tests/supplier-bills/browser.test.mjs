import {test} from "node:test";
import assert from "node:assert/strict";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {setup,seed} from "./fixture.mjs";

test("SB04 receipt → comparison → draft recovery → links and access",{timeout:235000},async t=>{
  const config=setup();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/goods-receipts",flags:{
    BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_ADJUSTMENTS_FIXTURE_UI:"1",
    BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1",BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI:"1",
    BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI:"1",BUSINESSOS_SUPPLIER_BILLS_FIXTURE_UI:"1"}},
  async(f,open)=>{
    const a=await seed(f,config);
    const page=await open(a.session);
    page.setDefaultTimeout(16000);
    await page.emulateMedia({reducedMotion:"reduce"});
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const link=name=>page.getByRole("link",{name,exact:true});
    const snap=async(name,width)=>{
      await page.setViewportSize({width,height:910});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/sb-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name);
    };
    try{
      await button("Open GRN-1").click();
      await link("Supplier bill").click();
      const reference=field("Invoice reference");
      await reference.waitFor();
      assert.equal(await reference.inputValue(),"INV-A");
      const qty=field("Billed quantity (KG)");
      assert.equal(await qty.inputValue(),"6");
      await page.getByRole("checkbox",{name:"GRN-2"}).check();
      assert.equal(await qty.inputValue(),"10");
      await reference.focus();await page.keyboard.press("Tab");
      assert.ok(await field("Invoice date").evaluate(el=>el.matches(":focus-visible") && globalThis.getComputedStyle(el).outlineStyle!=="none"));
      await field("Invoice date").fill("2026-12-22");
      await field("Due date").fill("2026-11-12");
      await field("Invoice total (INR)").fill("25.00");
      await button("Check differences").click();
      await page.getByText(/check the dates/).waitFor();
      await field("Due date").fill("2027-01-21");
      await qty.fill("11");
      await field("Unit price (INR)").fill("2.60");
      await field("Invoice tax (INR)").fill("0.10");
      await snap("entry",1440);
      await snap("entry-tablet",768);
      await snap("entry-phone",390);
      await snap("entry-narrow",320);
      await button("Check differences").click();
      for(const text of ["Unit price differs from PO","Entered tax differs from the PO quote","Quantity differs from delivery",
        "Isolated units need supplier review","Stated total differs from the entered lines and shipping"])
        await page.getByText(text,{exact:true}).waitFor();
      const calculated=page.getByText("Calculated from entered figures",{exact:true}).locator("..");
      assert.ok((await calculated.innerText()).includes("INR 28.70"));
      await snap("comparison",1280);
      await snap("comparison-phone",430);
      await button("Edit invoice").click();
      assert.equal(await qty.inputValue(),"11");
      await button("Check differences").click();
      const save=button("Save draft payable");
      await save.waitFor();
      await page.context().setOffline(true);
      await page.getByText(/Offline. Reconnect/).waitFor();
      assert.ok(await save.isDisabled());
      await page.context().setOffline(false);
      await save.click({trial:true});
      await page.route("**/api/v1/supplier-bills",async route=>{await route.fetch();await route.abort();},{times:1});
      await save.click();
      await button("Retry same draft").click();
      await page.getByText("Outstanding draft",{exact:true}).waitFor();
      assert.equal(await button("Mark paid").count(),0);
      assert.equal((await a.read()).body.items.length,1);
      await snap("draft",1920);
      await link("View GRN-2").click();
      await page.getByText("Goods receipt · GRN-2").waitFor();
      await link("Supplier bill").click();
      await page.getByText("Outstanding draft",{exact:true}).waitFor();
      await button("All supplier bills").click();
      await button("Open BILL-1").waitFor();
      await snap("journal",1280);
      await button("Open BILL-1").click();
      await link("View PO-1").click();
      await page.getByText(/Received 10 KG/).waitFor();
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1100));
      throw error;
    }
  });
});
