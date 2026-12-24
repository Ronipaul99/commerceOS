import { attest } from "./merge-fixture.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { merchant } from "../suppliers/fixture.mjs";

test("CM06 review, cancel, swap, consent conflict, retry, original profile and audit", async t => {
  await withWorkspaceBrowser(t, {
    path:"/workspaces/customers",
    flags:{ BUSINESSOS_STAGE_GOOGLE_AUTH:"0", BUSINESSOS_CUSTOMERS_FIXTURE_UI:"1" },
    customerPolicy:()=>true,customerMergePolicy:()=>true,
  }, async (fixture,open) => {
    await fixture.db.query(await readFile("scripts/local/local-outbox-fixture.sql","utf8"));
    const {owner,tenant} = await merchant(fixture,"Tenant A");
    const page = await open(owner);
    page.setDefaultTimeout(18000);
    const button = name => page.getByRole("button",{name,exact:true});
    const field = name => ["Branch","View","Status"].includes(name)
      ? page.getByRole("combobox",{name,exact:true}) : page.getByLabel(name,{exact:true});
    const snap = async (name,width) => {
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/merge-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    };
    await mkdir(".turbo/merge-evidence",{recursive:true});
    await page.emulateMedia({reducedMotion:"reduce"});
    try {
      await page.getByText(/No customers yet/).waitFor();
      const {db}=fixture;
      for(const name of ["Sample East","Sample West"]){
        await button("New customer").click();
        await field("Customer name").fill(name);
        await field("New interaction").fill("Visit to "+name);
        await field("Private notes").fill("Private "+name);
        await button("Add contact").click();
        await field("Phone number").fill("+91 00000 12345");
        if(name==="Sample East"){
          await field("Agreed to follow-up").check();
          await field("Consent source").fill("Agreed at counter");
        }
        await button("Save customer").click();
        if(name==="Sample West"){
          await page.getByLabel(/checked the shared contact/).check();
          await button("Save customer").click();
        }
        await page.getByText("No verified matches.").waitFor();
        await button("All customers").click();
      }
      const {rows}=await db.query("SELECT id FROM customers WHERE tenant_id=$1",[tenant]);
      assert.equal(rows.length,2);
      for(const row of rows)await attest(db,tenant,row.id);
      await button("View Sample East").click();
      const review=button("Review match");
      await review.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading",{name:"Review customer match"}).waitFor();
      assert.ok(await page.getByRole("heading",{name:"Review customer match"}).evaluate(el=>el===el.ownerDocument.activeElement));
      assert.equal(await button("Confirm merge").isDisabled(),true);
      assert.doesNotMatch(await page.locator("body").innerText(),/Private Sample|00000 12345/);
      await button("Keep separate").click();
      await review.waitFor();
      assert.equal((await db.query("SELECT * FROM customer_merge_links")).rowCount,0);
      await review.click();
      await button("Swap profiles").click();
      await page.locator("p").filter({hasText:"Sample East will become"}).waitFor();
      await button("Swap profiles").click();
      await page.locator("p").filter({hasText:"Sample West will become"}).waitFor();
      await snap("desktop",1366);
      await snap("tablet",820);
      await snap("mobile",320);
      await page.getByRole("combobox",{name:"Reason for merging"}).selectOption("CUSTOMER_CONFIRMED");
      await page.getByLabel(/I checked both profiles/).check();
      assert.ok(await button("Confirm merge").isDisabled());
      await page.getByLabel(/independently of the shared phone/).check();
      await page.route("**/api/v1/customers/merge",async route=>{
        const response=await route.fetch();
        assert.equal(response.status(),201);
        await route.abort();
      },{times:1});
      await button("Confirm merge").click();
      await button("Retry confirmation").click();
      await page.getByText("Profiles linked. Original records preserved.").waitFor();
      await page.getByText("Visit to Sample West").waitFor();
      await page.getByText("Visit to Sample East").waitFor();
      await page.getByText(/Linked profiles have conflicting permissions/).waitFor();
      assert.equal((await db.query("SELECT * FROM customer_merge_links")).rowCount,1);
      await snap("timeline",1366);
      await button("Review merge").click();
      await page.getByRole("heading",{name:"Merge audit"}).waitFor();
      assert.equal(await page.getByText("Visit to Sample West").count(),0);
      await snap("audit",820);
      await button("View original profile").click();
      await page.getByText("Read-only alias").waitFor();
      assert.equal(await button("Reveal & edit").count(),0);
      await button("Reveal original").click();
      await page.getByText("Private Sample West").waitFor();
      await button("Hide private details").click();
      await button("Open active profile").click();
      await page.getByRole("heading",{name:"Sample East"}).waitFor();
      await button("All customers").click();
      await button("View Sample East").waitFor();
      assert.equal(await button("View Sample West").count(),0);
    } catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1300));
      throw error;
    }
  });
});
