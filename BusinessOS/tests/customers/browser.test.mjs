import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { merchant } from "../suppliers/fixture.mjs";

test("CRM4 customer directory, privacy, retry and counter selection across viewports", async t => {
  await withWorkspaceBrowser(t, {
    path:"/workspaces/customers",
    flags:{ BUSINESSOS_STAGE_GOOGLE_AUTH:"0", BUSINESSOS_CUSTOMERS_FIXTURE_UI:"1" },
    customerPolicy:()=>true,
  }, async (fixture,open) => {
    await fixture.db.query(await readFile("scripts/local/local-outbox-fixture.sql","utf8"));
    const {owner} = await merchant(fixture,"Tenant A");
    const page = await open(owner);
    page.setDefaultTimeout(10000);
    const button = name => page.getByRole("button",{name,exact:true});
    const field = name => ["Branch","View","Status"].includes(name)
      ? page.getByRole("combobox",{name,exact:true}) : page.getByLabel(name,{exact:true});
    const snap = async (name,width) => {
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/customer-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    };
    await mkdir(".turbo/customer-evidence",{recursive:true});
    await page.emulateMedia({reducedMotion:"reduce"});
    try {
      await page.getByText(/No customers yet/).waitFor();
      await button("Anonymous walk-in").click();
      await page.getByText(/Anonymous walk-in selected/).waitFor();
      assert.equal((await fixture.db.query("SELECT * FROM customers")).rowCount,0);
      await button("New customer").focus();
      await page.keyboard.press("Enter");
      await field("Customer name").fill("Sample Shopper");
      await page.keyboard.press("Tab");
      assert.ok(await field("How they found us").evaluate(el=>el.matches(":focus-visible") &&
        (globalThis.getComputedStyle(el).outlineStyle!=="none" || globalThis.getComputedStyle(el).boxShadow!=="none")));
      await field("Tags").fill("Regular, Local");
      await field("New interaction").fill("Visited counter");
      await button("Add contact").click();
      await field("Phone number").fill("+91 00000 12345");
      await field("Agreed to follow-up").check();
      await field("Consent source").fill("Agreed at counter");
      await button("Add address").click();
      await field("Label").fill("Home");
      await field("Address").fill("Example Street");
      await snap("mobile",320);
      await snap("tablet",820);
      await page.route("**/api/v1/customers",async route=>{
        const response=await route.fetch();
        assert.equal(response.status(),201);
        await route.abort();
      },{times:1});
      await button("Save customer").click();
      await button("Retry save").click();
      await page.getByText("Visited counter").waitFor();
      assert.equal((await fixture.db.query("SELECT * FROM customers")).rowCount,1);
      assert.doesNotMatch(await page.locator("body").innerText(),/Example Street|00000|Agreed at counter/);
      await button("Select customer").click();
      await page.getByText(/Customer selected/).waitFor();
      await snap("history",1366);
      await button("All customers").click();
      await field("Find customer").fill("+910000012345");
      await button("Search").click();
      await page.getByRole("heading",{name:"Search results"}).waitFor();
      await field("Find customer").fill("");
      await snap("directory",1366);
      await button("View Sample Shopper").click();
      page.once("dialog",dialog=>dialog.accept());
      const [file]=await Promise.all([page.waitForEvent("download"),button("Export profile").click()]);
      assert.equal(JSON.parse(await readFile(await file.path(),"utf8")).addresses[0].address,"Example Street");
      await button("Reveal & edit").click();
      assert.equal(await field("Address").inputValue(),"Example Street");
      await field("Agreed to follow-up").uncheck();
      await button("Save customer").click();
      await page.getByText("Profile updated").waitFor();
      await page.getByText("No follow-up permission",{exact:true}).waitFor();
      await button("Reveal & edit").click();
      await field("Address").waitFor();
      await page.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");
        channel.close();
      });
      await page.getByText("Workspace changed. Refresh customers.").waitFor();
      assert.equal(await field("Address").count(),0);
    } catch (error) {
      t.diagnostic((await page.locator("body").innerText()).slice(-800));
      throw error;
    }
  });
});
