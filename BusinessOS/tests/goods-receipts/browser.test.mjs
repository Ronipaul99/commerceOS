import {test} from "node:test";
import assert from "node:assert/strict";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {setup,seed} from "./fixture.mjs";

test("GR03-07 receive, inspect, recover, print and complete",{timeout:200000},async t=>{
  const config=setup();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/purchase-orders",
    flags:{BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1",BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI:"1",
      BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_ADJUSTMENTS_FIXTURE_UI:"1",BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI:"1"}},
  async(f,open)=>{
    const a=await seed(f,config);
    const page=await open(a.session);
    page.setDefaultTimeout(14000);
    await page.emulateMedia({reducedMotion:"reduce"});
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const snap=async(name,width)=>{
      await page.setViewportSize({width,height:910});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/grn-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name);
    };
    try{
      await button("Open PO-1").click();
      await page.getByRole("link",{name:"Receive goods",exact:true}).click();
      const scan=field("Scan SKU or barcode");
      await scan.waitFor();
      await snap("order",1280);
      await field("Delivery reference").fill("DEL-001");
      await scan.fill("UNKNOWN");await scan.press("Enter");
      await page.getByText(/No exact match/).waitFor();
      await scan.fill("BOWL");await scan.press("Enter");
      const qty=field("Delivered (KG)");
      await qty.fill("6");
      await scan.fill("BOWL");await scan.press("Enter");
      await page.getByText(/already added/).waitFor();
      assert.equal(await qty.inputValue(),"6");
      await qty.focus();await page.keyboard.press("Tab");
      assert.ok(await field("Lot reference (optional)").evaluate(el=>el.matches(":focus-visible") && globalThis.getComputedStyle(el).outlineStyle!=="none"));
      await button("Inspect").click();
      await field("Damaged").fill("1");
      await field("Private inspection note").fill("Crushed packaging");
      await page.getByText(/Accepted 5 KG/).waitFor();
      await snap("inspection",1440);
      await snap("tablet",768);
      await snap("mobile",390);
      await snap("narrow",320);
      await button("Review delivery").click();
      await button("Confirm receipt").waitFor();
      await snap("review",430);
      await page.context().setOffline(true);
      await page.getByText(/Offline. Reconnect/).waitFor();
      assert.ok(await button("Confirm receipt").isDisabled());
      await page.context().setOffline(false);
      await button("Confirm receipt").click({trial:true});
      await page.route("**/api/v1/goods-receipts",async route=>{await route.fetch();await route.abort();},{times:1});
      await button("Confirm receipt").click();
      await button("Retry delivery").click();
      await page.getByText(/Isolated · awaiting review/).waitFor();
      await snap("posted",1920);
      await page.emulateMedia({media:"print"});
      assert.ok(await page.getByText("Goods receipt · GRN-1").isVisible());
      assert.ok(!await page.getByText(/Crushed packaging/).isVisible());
      await snap("print",1280);
      await page.emulateMedia({media:"screen"});
      const history=(await a.get("").expect(200)).body;
      assert.equal(history.items.length,1);
      const detail=(await a.get("/"+history.items[0].id)).body;
      const checker=await open(a.manager);
      checker.setDefaultTimeout(14000);
      const inspection=await page.getByRole("link",{name:"View inspection"}).getAttribute("href");
      assert.ok(inspection.includes(detail.lines[0].dispositions[0].adjustmentId));
      await checker.goto(new globalThis.URL(inspection,page.url()).href);
      const approve=checker.getByRole("button",{name:"Approve and post",exact:true});
      await approve.waitFor();
      assert.equal(await checker.getByText(/Crushed packaging/).count(),0);
      checker.once("dialog",dialog=>dialog.accept());
      await approve.click();
      await checker.getByRole("heading",{name:"Posted",exact:true}).waitFor();
      await checker.screenshot({path:".turbo/grn-evidence/checker.png",fullPage:true});
      await button("Order progress and receipts").click();
      await button("Open GRN-1").click();
      await page.getByText("Quarantine posted").waitFor();
      await button("Order progress and receipts").click();
      await field("Delivery reference").fill("DEL-002");
      await button("Add BOWL").click();
      await qty.fill("4");
      await button("Accept all").click();
      await button("Review delivery").click();
      await button("Confirm receipt").click();
      await page.getByText("Goods receipt · GRN-2").waitFor();
      await page.getByRole("link",{name:"View purchase order",exact:true}).click();
      await page.getByText(/Received 10 KG/).waitFor();
      assert.equal(await button("Revise").count(),0);
      await page.getByRole("link",{name:"View receipts",exact:true}).click();
      await page.getByText("No outstanding units.").waitFor();
      await checker.goto(page.url());
      await checker.waitForLoadState("domcontentloaded");
      assert.equal(await checker.getByText(/Crushed packaging|Open GRN-1/).count(),0);
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-900));
      throw error;
    }
  });
});
