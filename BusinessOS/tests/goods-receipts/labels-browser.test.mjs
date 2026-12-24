import {test} from "node:test";
import assert from "node:assert/strict";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {setup} from "./fixture.mjs";
import {deliveryPlan} from "./carton-fixture.mjs";

test("GR03-BC05/06 keyboard carton scan, posted recovery and label reconciliation",{timeout:260000},async t=>{
  const config=setup();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/goods-receipts",
    flags:{BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1",BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI:"1",
      BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_ADJUSTMENTS_FIXTURE_UI:"1",BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI:"1"}} ,
  async(f,open)=>{
    const {a,first}=await deliveryPlan(f,config);
    await a.make(); // PO-3 is issued after the variant switches to EA. PO-1 retains its original KG snapshot.
    const page=await open(a.session);
    page.setDefaultTimeout(18000);
    await page.emulateMedia({reducedMotion:"reduce"});
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const scan=field("Scan or enter barcode");
    const snap=async(name,width)=>{
      await page.setViewportSize({width,height:880});
      await page.evaluate(()=>globalThis.scrollTo({top:0,behavior:"instant"}));
      await page.screenshot({path:".turbo/bc05/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name);
    };
    try{
      await scan.fill("UNKNOWN");await scan.press("Enter");
      await page.getByText(/No available carton/).waitFor();
      await scan.fill("000BOX");
      const start=Date.now();
      await scan.press("Enter");
      await page.getByText(/Expected at PO cost/).waitFor();
      t.diagnostic("Scan to preview "+(Date.now()-start)+" ms");
      await field("Delivery reference").fill("BOX-01");
      await page.keyboard.press("Tab");
      assert.ok(await field("Invoice reference (optional)").evaluate(el=>el.matches(":focus-visible")&&globalThis.getComputedStyle(el).outlineStyle!=="none"));
      const group=sku=>page.getByRole("group",{name:sku});
      await group(/BOWL ·/).getByRole("button",{name:"Accept all",exact:true}).click();
      await group(/BOWL-L ·/).getByText("Inspect",{exact:true}).click();
      await field("Damaged").fill("1");
      await field("Private inspection note").fill("One crushed");
      await snap("inspection",1366);await snap("tablet",768);await snap("narrow",320);
      await button("Review delivery").click();
      await field("Recheck carton label").fill("wrong");
      assert.ok(await button("Confirm receipt").isDisabled());
      await field("Recheck carton label").fill("000BOX");
      await field("Recheck carton label").press("Enter");
      await snap("review",390);
      await button("Confirm receipt").click();
      await page.getByText(/Accepted 3 · Labelled 0/).waitFor();
      const small=group(/BOWL · Not started/),large=group(/BOWL-L · Not started/);
      await small.getByLabel("Scan or enter sample").fill("000123");
      await small.getByText("Confirm existing labels").click();
      await page.getByText(/Accepted 10 · Labelled 10/).waitFor();
      await large.getByLabel("Scan or enter sample").fill("000123");
      assert.ok(await large.getByText("Print unit labels").isDisabled());
      await large.getByLabel("Scan or enter sample").fill("000456");
      await page.evaluate(()=>{globalThis.print=()=>{
        const labels=[...globalThis.document.querySelectorAll('[aria-label="Receiving label"]')];
        globalThis.copies=labels.map(el=>el.textContent);
      };});
      await large.getByText("Print unit labels").click();
      await page.getByText(/Print batch awaiting/).waitFor();
      await page.waitForFunction(()=>globalThis.copies?.length===3);
      const copies=await page.evaluate(()=>globalThis.copies);
      assert.equal(copies.length,3);
      assert.ok(copies.every(label=>label.includes("000456")&&!label.includes("INR")));
      await snap("labels",1280);
      await page.reload();
      await scan.fill(first.code);await scan.press("Enter");
      await page.getByText(/Already posted/).waitFor();
      await field("Applied count").fill("2");
      await field("Reason").fill("Paper jam");
      await field("Scan or enter sample").fill("000456");
      await button("Confirm applied").click();
      await page.getByText(/Accepted 3 · Labelled 2 · Pending 0 · Remaining 1/).waitFor();
      await snap("recovery",390);
      assert.equal((await a.get("").expect(200)).body.items.length,1);
      await button("All deliveries").click();
      await button("Receive PO-3").click();
      await field("Delivery reference").fill("DOCK-01");
      await button("Add BOWL").click();
      await field("Delivered (EA)").fill("2");
      await button("Accept all").click();await button("Review delivery").click();
      await button("Assign new carton label").click();
      const assigned=await page.getByText(/Dock carton · AMB-/).innerText();
      assert.ok(await button("Confirm receipt").isDisabled());
      await field("Recheck carton label").fill(assigned.split(" · ")[1]);
      await button("Confirm receipt").click();
      await page.getByText("Goods receipt · GRN-2").waitFor();
    }catch(e){t.diagnostic((await page.locator("body").innerText()).slice(-1400));throw e;}
  });
});
