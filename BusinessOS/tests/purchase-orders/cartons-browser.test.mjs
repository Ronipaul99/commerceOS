import { test } from "node:test";
import assert from "node:assert/strict";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { setup,seed } from "./fixture.mjs";

test("PO-BC04-D plan two cartons, approve, print, verify and reprint", {timeout:240000}, async t=>{
  await withWorkspaceBrowser(t,{...setup(),path:"/workspaces/purchase-orders",
    flags:{BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1",BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI:"1"}},
  async(f,open)=>{
    const {owner,checker,branches,variantId,draft}=await seed(f);
    let page=await open(owner);
    const errors=[];
    const configure=async()=>{
      page.setDefaultTimeout(16000);
      await page.emulateMedia({reducedMotion:"reduce"});
      page.on("dialog",d=>d.accept());
      page.on("pageerror",error=>errors.push(error.message));
    };
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const select=(name,value)=>page.getByRole("combobox",{name,exact:true}).selectOption(value);
    const snapshot=async name=>{
      for (const width of [320,390,768,1440]) {
        await page.setViewportSize({width,height:960});
        await page.evaluate(()=>globalThis.scrollTo({top:0,behavior:"instant"}));
        assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" "+width);
        if (width!==320) await page.screenshot({path:".turbo/bc04/"+name+"-"+width+".png",fullPage:true});
      }
    };
    await configure();
    await button("New order").click();
    await select("Branch",branches[0]);
    await select("Supplier",draft.supplierId);
    await field("Expected delivery").fill("2027-01-15");
    await field("Shipping instructions").fill("Deliver to West");
    await select("Add stock item",variantId);
    await field("Quantity (EA)").fill("10");
    await field("Unit cost").fill("100");
    await button("Plan cartons").press("Enter");
    const carton=i=>page.getByRole("group",{name:"Carton "+i,exact:true});
    await carton(1).getByLabel("BOX (EA)").fill("6");
    await carton(1).getByLabel(/Supplier box reference/).fill("0017");
    await button("Add carton").click();
    await carton(2).getByLabel("BOX (EA)").fill("5");
    await button("Save draft").click();
    await page.getByText(/Cartons exceed/).waitFor();
    await carton(2).getByLabel("BOX (EA)").fill("4");
    await page.getByText(/10 of 10 EA planned/).waitFor();
    await snapshot("plan");
    const start=Date.now();
    await button("Save draft").click();
    await page.getByText("Labels available after approval").waitFor();
    t.diagnostic("Save to carton review "+(Date.now()-start)+" ms");
    assert.equal(await button("Print carton label").count(),0);
    assert.ok(await button("Approve order").isDisabled());
    page=await open(checker);
    await configure();
    await button("Open PO-1").click();
    await button("Approve order").click();
    await button("Print carton label").waitFor();
    const code=async()=> (await page.getByText(/^Box code/).innerText()).split(" · ")[1];
    const first=await code();
    await select("Review carton","1");
    const second=await code();
    assert.notEqual(first,second);
    const scan=async value=>{
      await field("Scan or enter barcode").fill(value);
      await field("Scan or enter barcode").press("Enter");
    };
    await scan(first);
    await page.getByText(/Label does not match/).waitFor();
    await scan(second);
    await page.getByText("Label matches carton 2.").waitFor();
    assert.ok(await field("Scan or enter barcode").evaluate(el=>el.matches(":focus")));
    await snapshot("review");
    await page.evaluate(()=>{
      globalThis.printed=[];
      globalThis.print=()=>{
        const label=globalThis.document.querySelector('[aria-label="Carton label"]');
        globalThis.capturedLabel=label.cloneNode(true);
        globalThis.printed.push({text:label?.textContent,code:label?.querySelector("svg")?.getAttribute("aria-label"),
          bars:label?.querySelectorAll("rect").length,rect:label?.getBoundingClientRect().width});
      };
    });
    await page.route("**/cartons/*/print",async route=>{await route.fetch();await route.abort();},{times:1});
    await button("Print carton label").click();
    await button("Retry save").click();
    await field("Reprint reason").waitFor();
    assert.ok(await button("Reprint label").isDisabled());
    await field("Reprint reason").fill("Damaged paper");
    await button("Reprint label").click();
    await page.getByText("Print requests · 2").waitFor();
    const prints=await page.evaluate(()=>globalThis.printed);
    assert.deepEqual(prints.map(p=>p.code),[second,second]);
    assert.ok(prints.every(p=>p.bars===82 && !p.text.includes("INR")));
    assert.equal((await f.db.query("SELECT * FROM po_carton_prints")).rows.length,2);
    assert.equal((await f.db.query("SELECT * FROM stock_movements")).rows.length,0);
    // Inspect the exact portal node captured while print() was active, under Chromium print media.
    await page.emulateMedia({media:"print"});
    await page.evaluate(()=>globalThis.document.body.append(globalThis.capturedLabel));
    const sheet=page.getByRole("region",{name:"Carton label"});
    await sheet.waitFor();
    assert.ok(await page.getByText(/Original order total/).isHidden());
    assert.ok(await sheet.getByText("PO-1 · Carton 2").isVisible());
    assert.ok(await sheet.getByText(second,{exact:true}).isVisible());
    await sheet.screenshot({path:".turbo/bc04/label.png"});
    assert.deepEqual(errors,[]);
  });
});
