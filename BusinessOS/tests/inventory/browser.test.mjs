import assert from "node:assert/strict";
import { test } from "node:test";
import process from "node:process";
import { resolve } from "node:path";
import { URL } from "node:url";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { seed, setup } from "./fixture.mjs";

test("INV05-07 owner receives, issues and corrects stock", {timeout:210000},async t=>{
  const config=setup();
  const flags={ BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1" };
  await withWorkspaceBrowser(t,{path:"/workspaces/inventory",flags,...config},async (fixture,open)=>{
    const start=await open(await fixture.session());
    const a=await seed(fixture,config,"Tenant A",new URL(start.url()).origin);
    const page=await open(a.session);
    page.setDefaultTimeout(10000);
    page.on("pageerror",error=>t.diagnostic(error.message));
    await page.emulateMedia({reducedMotion:"reduce"});
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const text=name=>page.getByText(name,{exact:true});
    const confirm=async name=>Promise.all([page.waitForEvent("dialog").then(dialog=>dialog.accept()),button(name).press("Enter")]);
    await button("Receive stock").click();
    await field("Find a product or SKU").fill("BOWL");
    await button("Search").click();
    await button("Clay bowl").click();
    await button("BOWL / Small").click();
    const quantity=field("Quantity (KG)"),reference=field("Document line reference");
    await quantity.fill("1.250");
    await reference.fill("RECEIVE-7");
    await confirm("Confirm receive stock");
    await text("Stock posted / RECEIVE-7").waitFor();
    await text("Available 1.25 KG / Reserved 0 KG").waitFor();
    for(const width of [1920,1440,1280,768,430,390,320]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),"Reflow "+width);
      if(process.env.M0305_EVIDENCE_DIR && [1440,768,390].includes(width)) {
        await page.screenshot({path:resolve(process.env.M0305_EVIDENCE_DIR,"receipt-"+width+".png"),fullPage:false});
      }
    }
    await page.getByRole("combobox",{name:"Action"}).selectOption("ISSUE");
    await quantity.fill("2");
    await reference.fill("USE-7");
    await confirm("Confirm issue stock");
    await page.getByRole("alert").filter({hasText:"enough available"}).waitFor();
    assert.equal(await quantity.inputValue(),"2");
    await button("Refresh stock").click();
    await quantity.fill("0.25");
    await confirm("Confirm issue stock");
    await text("Available 1 KG / Reserved 0 KG").waitFor();
    await button("View history").click();
    await button("Correct entry").first().click();
    await reference.fill("FIX-7");
    await confirm("Confirm correct entry");
    await text("Stock posted / FIX-7").waitFor();
    await text("Available 1.25 KG / Reserved 0 KG").waitFor();
    await a.post({expectedVersion:3,reference:"OTHER",quantity:"1"}).expect(201);
    await quantity.fill("0.25");
    await reference.fill("NEXT");
    await confirm("Confirm receive stock");
    await page.getByRole("alert").filter({hasText:"Stock changed"}).waitFor();
    await button("Refresh stock").click();
    await text("Available 2.25 KG / Reserved 0 KG").waitFor();
    await page.route("**/api/v1/inventory/movements",async route=>{
      await route.fetch();
      await route.abort();
    },{times:1});
    await confirm("Confirm receive stock");
    await button("Retry posting").click();
    await text("Stock posted / NEXT").waitFor();
    await text("Available 2.5 KG / Reserved 0 KG").waitFor();
    await page.route("**/api/v1/inventory/balances?*",route=>route.abort(),{times:1});
    await reference.fill("FINAL");
    await quantity.fill("1");
    await confirm("Confirm receive stock");
    await text("Stock posted / FINAL").waitFor();
    await page.getByText(/Stock view is stale/).waitFor();
    await button("Refresh stock").click();
    await text("Available 3.5 KG / Reserved 0 KG").waitFor();
    t.diagnostic("Confirmed receipt, rejected excessive issue, recovered and corrected issue. Seven viewport widths.");
  });
});
