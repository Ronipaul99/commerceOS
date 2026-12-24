import {test} from "node:test";
import assert from "node:assert/strict";
import {URL} from "node:url";
import {withWorkspaceBrowser} from "../workspaces/browser-fixture.mjs";
import {options,prepare} from "./fixture.mjs";

test("SB7 session to request and allocation on retry",{timeout:260000},async t=>{
  const config=options();
  await withWorkspaceBrowser(t,{...config,path:"/workspaces/social-sessions",flags:{
    BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_SOCIAL_BOOKINGS_FIXTURE_UI:"1",BUSINESSOS_SOCIAL_SESSIONS_FIXTURE_UI:"1",BUSINESSOS_CUSTOMERS_FIXTURE_UI:"1",
  }},async(f,open)=>{
    const start=await open(await f.session());
    const {a,start:sale,reservationId,create}=await prepare(f,config,new URL(start.url()).origin);
    await start.close();
    const page=await open(a.session);
    await page.emulateMedia({reducedMotion:"reduce"});
    page.setDefaultTimeout(16000);
    const button=name=>page.getByRole("button",{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    async function snap(name,width){
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>globalThis.scrollTo(0,0));
      await page.screenshot({path:".turbo/booking-evidence/"+name+".png",fullPage:true});
      assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),name+" reflow");
    }
    try{
      const combo=name=>page.getByRole("combobox",{name,exact:true});
      await combo("Branch").selectOption(sale.branchId);
      await button("Open "+sale.reference).click();
      await page.getByRole("link",{name:"View booking",exact:true}).click();
      const total=page.getByText(/Current total/);
      await total.waitFor();
      await snap("hold",1366);
      await page.context().setOffline(true);
      await page.getByText(/Offline. Reconnect/).waitFor();
      assert.ok(await button("Convert to allocation").isDisabled());
      await page.context().setOffline(false);
      await button("Cancel hold").click();
      await button("Confirm release").click();
      await page.getByText("This hold was released.").waitFor();
      await snap("released",320);
      config.reservations.policy=()=>({version:2,ttlSeconds:5});
      const due=await create();
      await due.hold().expect(201);
      await button("All bookings").click();
      await button("View Sample Shopper BOWL-L").click();
      await page.getByText(/This hold expired/).waitFor();
      await snap("expired",320);
      config.reservations.policy=()=>({version:3,ttlSeconds:300});
      const followup=await create();
      await followup.hold().expect(201);
      await button("All bookings").click();
      await button("View Sample Shopper BOWL-L").waitFor();
      await snap("list",820);
      await button("View Sample Shopper BOWL-L").click();
      await button("Record payment request").focus();
      await page.keyboard.press("Enter");
      await field("Amount (INR)").fill("1.234");
      await button("Record request").click();
      await page.getByText(/at most two decimal places/).waitFor();
      await field("Amount (INR)").fill("1.00");
      await page.keyboard.press("Tab");
      assert.ok(await button("Back").evaluate(el=>el.matches(":focus-visible") &&
        (globalThis.getComputedStyle(el).outlineStyle!=="none" || globalThis.getComputedStyle(el).boxShadow!=="none")));
      await snap("request",320);
      await button("Record request").click();
      await page.getByText(/Payment unverified/).waitFor();
      await button("Convert to allocation").click();
      await snap("confirm",820);
      await page.route("**/api/v1/social-bookings/*/convert",async route=>{
        const response=await route.fetch();assert.equal(response.status(),200);await route.abort();
      },{times:1});
      await button("Confirm allocation").click();
      await button("Retry save").waitFor();
      await snap("retry",320);
      await button("Retry save").click();
      await page.getByText(/Stock allocated in test mode/).waitFor();
      await snap("allocated",1366);
      await snap("mobile",320);
      assert.equal((await f.db.query("SELECT * FROM social_booking_actions WHERE action='CONVERT'")).rowCount,1);
      assert.equal((await f.db.query("SELECT state FROM reservations WHERE id=$1",[reservationId])).rows[0].state,"RELEASED");
      await page.evaluate(()=>{
        const channel=new globalThis.BroadcastChannel("businessos-workspace-context");
        channel.postMessage("changed");channel.close();
      });
      await page.getByText("Workspace changed. Refresh bookings.").waitFor();
      assert.equal(await page.getByText(/Payment unverified/).count(),0);
    }catch(error){
      t.diagnostic((await page.locator("body").innerText()).slice(-1100));throw error;
    }
  });
});
