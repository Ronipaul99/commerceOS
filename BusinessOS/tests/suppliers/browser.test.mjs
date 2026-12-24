import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { merchant } from "./fixture.mjs";

test("S4 owner directory, branch lookup, CSV and archive across viewports", async t => {
  await withWorkspaceBrowser(t, {
    path:"/workspaces/suppliers",
    flags:{ BUSINESSOS_STAGE_GOOGLE_AUTH:"0", BUSINESSOS_SUPPLIERS_FIXTURE_UI:"1" },
    supplierAccess:()=>true,
  }, async (fixture,open) => {
    const {owner,branches} = await merchant(fixture,"Tenant A");
    const page = await open(owner);
    page.setDefaultTimeout(10000);
    const button = name => page.getByRole("button",{name,exact:true});
    const field = name => ["Branch","View","Status"].includes(name)
      ? page.getByRole("combobox",{name,exact:true}) : page.getByLabel(name,{exact:true});
    const snap = async (name,width) => {
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/supplier-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    };
    await mkdir(".turbo/supplier-evidence",{recursive:true});
    await page.emulateMedia({reducedMotion:"reduce"});
    try {
      await page.getByText(/No suppliers yet/).waitFor();
      await button("New supplier").focus();
      await page.keyboard.press("Enter");
      await field("Supplier name").fill("North Supply");
      await page.keyboard.press("Tab");
      assert.ok(await field("Supplier code").evaluate(el=>el.matches(":focus-visible") &&
        (globalThis.getComputedStyle(el).outlineStyle!=="none" || globalThis.getComputedStyle(el).boxShadow!=="none")));
      await field("Supplier code").fill("NORTH");
      await button("Save supplier").click();
      await page.getByText("Select at least one active branch.").waitFor();
      await page.getByRole("checkbox",{name:/WEST/}).check();
      await field("Payment terms").fill("Due on delivery");
      await field("Lead time in days").fill("3");
      await button("Add contact").click();
      await field("Contact name").fill("Sam");
      await field("Email").fill("sam@example.test");
      await page.getByLabel(/last 4 digits/).fill("0123");
      await snap("mobile",320);
      await snap("tablet",820);
      // Lose a successful response. The retry must return the existing receipt.
      await page.route("**/api/v1/suppliers",async route=>{
        const response = await route.fetch();
        assert.equal(response.status(),201);
        await route.abort();
      },{times:1});
      await button("Save supplier").click();
      await button("Retry save").click();
      await page.getByText("North Supply added.").waitFor();
      const view=button("View North Supply NORTH");
      await view.waitFor();
      assert.equal(await view.count(),1);
      await snap("directory",1440);
      await snap("directory-mobile",390);
      await page.setViewportSize({width:1440,height:900});
      await button("New supplier").click();
      await field("Supplier name").fill("North Supply");
      await field("Supplier code").fill("NORTH2");
      await page.getByRole("checkbox",{name:/WEST/}).check();
      await button("Save supplier").click();
      await page.getByRole("checkbox",{name:/I checked the name/}).waitFor();
      assert.ok(await button("Save supplier").isDisabled());
      await field("Supplier name").fill("Another supplier");
      assert.ok(await button("Save supplier").isEnabled());
      page.once("dialog",dialog=>dialog.accept());
      await button("Cancel").click();
      await field("Search suppliers").fill("north");
      await field("Branch").selectOption(branches[1]);
      await field("View").selectOption("LOOKUP");
      await button("Apply filters").click();
      await page.getByText(/No suppliers match/).waitFor();
      await field("Branch").selectOption(branches[0]);
      await button("Apply filters").click();
      await view.waitFor();
      await snap("lookup",1440);
      const download = page.waitForEvent("download");
      await button("Export CSV").click();
      const csv = await readFile(await (await download).path(),"utf8");
      assert.match(csv,/Due on delivery/);
      assert.doesNotMatch(csv,/sam@example|0123/);
      await view.click();
      assert.equal(await field("Email").inputValue(),"sam@example.test");
      await snap("edit",1440);
      await field("Status").selectOption("ARCHIVED");
      page.once("dialog",dialog=>dialog.accept());
      await button("Save changes").click();
      await page.getByText("North Supply archived.").waitFor();
      await view.waitFor();
      await field("Branch").selectOption(branches[0]);
      await field("View").selectOption("LOOKUP");
      await button("Apply filters").click();
      await page.getByText(/No suppliers match/).waitFor();
      await button("Clear").click();
      await view.click();
      await field("Email").waitFor();
      await page.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");
        channel.close();
      });
      await page.getByText("Workspace changed. Refresh the directory.").waitFor();
      assert.equal(await field("Email").count(),0);
    } catch (error) {
      t.diagnostic((await page.locator("body").innerText()).slice(-800));
      throw error;
    }
  });
});
