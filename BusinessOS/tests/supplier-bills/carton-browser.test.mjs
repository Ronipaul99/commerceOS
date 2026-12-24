import assert from "node:assert/strict";
import {test} from "node:test";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {deliveryPlan} from "../goods-receipts/carton-fixture.mjs";
import {setup} from "./fixture.mjs";

test("SB06 scanner → GRN → disputed supplier bill → original sources",{timeout:250000},async t=>{
  const config=setup();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/goods-receipts",flags:{
    BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_ADJUSTMENTS_FIXTURE_UI:"1",
    BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1",BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI:"1",
    BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI:"1",BUSINESSOS_SUPPLIER_BILLS_FIXTURE_UI:"1"}},
  async(f,open)=>{
    const {a,first}=await deliveryPlan(f,config);
    const page=await open(a.session);
    page.setDefaultTimeout(18000);
    await page.emulateMedia({reducedMotion:"reduce"});
    const field=name=>page.getByLabel(name,{exact:true});
    const button=name=>page.getByRole("button",{name,exact:true});
    const link=name=>page.getByRole("link",{name,exact:true});
    const journal=async()=>(await a.send("get","supplier-bills").expect(200)).body.items;
    const capture=async(name,width)=>{
      await page.setViewportSize({width,height:910});
      await page.evaluate(()=>globalThis.scrollTo({top:0,behavior:"instant"}));
      await page.screenshot({path:".turbo/sb-bc05/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name);
    };
    try{
      const scanner=field("Scan or enter barcode");
      await scanner.fill("000BOX");await scanner.press("Enter");
      await page.getByText("Expected at PO cost · INR 1500.00").waitFor();
      assert.deepEqual(await journal(),[]);
      await field("Delivery reference").fill("DEL-A");
      await field("Invoice reference (optional)").fill("SB-0001");
      const small=page.getByRole("group",{name:/BOWL · Small/});
      const large=page.getByRole("group",{name:/BOWL-L · Large/});
      await small.getByRole("button",{name:"Accept all"}).click();
      await large.getByRole("button",{name:"Inspect",exact:true}).click();
      await field("Damaged").fill("1");
      await field("Private inspection note").fill("Crushed packaging");
      await button("Review delivery").click();
      await field("Recheck carton label").fill("000BOX");
      await button("Confirm receipt").click();
      await page.getByText("Goods receipt · GRN-1").waitFor();
      await button("Reload labels").click({trial:true});
      assert.deepEqual(await journal(),[]);
      const start=Date.now();
      await link("Supplier bill").click();
      const invoice=field("Invoice reference");
      await invoice.waitFor();
      t.diagnostic("GRN link to bill editor "+(Date.now()-start)+" ms");
      assert.equal(await invoice.inputValue(),"SB-0001");
      assert.equal(await field("Invoice total (INR)").inputValue(),"");
      const quantity=large.getByLabel("Billed quantity (EA)");
      const price=large.getByLabel("Unit price (INR)");
      assert.equal(await small.getByLabel("Billed quantity (EA)").inputValue(),"10");
      assert.equal(await small.getByLabel("Unit price (INR)").inputValue(),"100.00");
      assert.equal(await quantity.inputValue(),"4");
      assert.equal(await price.inputValue(),"125.00");
      await page.getByText(/Open 4 · Delivered 4 · Accepted 3 · Damaged 1/).waitFor();
      await invoice.focus();await page.keyboard.press("Tab");
      assert.ok(await field("Invoice date").evaluate(el=>el.matches(":focus-visible")&&globalThis.getComputedStyle(el).outlineStyle!=="none"));
      await capture("handoff",768);
      await field("Invoice date").fill("2026-12-24");
      await field("Due date").fill("2027-01-24");
      await field("Invoice total (INR)").fill("1500.00");
      await quantity.fill("5");await price.fill("126.00");
      await large.getByLabel("Invoice tax (INR)").fill("1.00");
      await button("Check differences").click();
      for(const text of ["Unit price differs from PO","Entered tax differs from the PO quote","Quantity differs from delivery",
        "Isolated units need supplier review","Stated total differs from the entered lines and shipping","Review needed"])
        await page.getByText(text,{exact:true}).waitFor();
      const amount=async label=>(await page.getByText(label,{exact:true}).locator("..").innerText()).slice(label.length).trim();
      assert.equal(await amount("Calculated from entered figures"),"INR 1631.00");
      assert.equal(await amount("Supplier total"),"INR 1500.00");
      await capture("comparison",1366);await capture("narrow",320);
      assert.deepEqual(await journal(),[]);
      await button("Save draft payable").click();
      await page.getByText("Outstanding draft",{exact:true}).waitFor();
      await page.getByText("Review needed",{exact:true}).waitFor();
      assert.equal(await amount("Outstanding draft"),"INR 1500.00");
      assert.equal(await button("Mark paid").count(),0);
      await capture("draft",390);
      const [bill]=await journal();
      assert.deepEqual([bill.reference,bill.totalMinor,bill.comparison,bill.dueDate],["SB-0001","150000","REVIEW","2027-01-24"]);
      await link("View GRN-1").click();
      await page.getByText("Received carton · "+first.code).waitFor();
      await button("Reload labels").click({trial:true});
      await link("Supplier bill").click();
      await page.getByText("Outstanding draft",{exact:true}).waitFor();
      assert.equal((await journal()).length,1);
      await link("View PO-2").click();
      await page.getByText(/Received 4 EA/).waitFor();
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1200));
      throw error;
    }
  });
});
