import assert from "node:assert/strict";
import { resolve } from "node:path";
import { URL } from "node:url";
import { test } from "node:test";
import process from "node:process";
import { withWorkspaceBrowser } from "../workspaces/browser-fixture.mjs";
import { setup,seed } from "./fixture.mjs";

test("CNT08-07 Owner assignment, tablet resume and supervisor recount",{timeout:240000},async t=>{
  const config=setup();
  const flags={BUSINESSOS_STAGE_GOOGLE_AUTH:"0",BUSINESSOS_INVENTORY_FIXTURE_UI:"1",BUSINESSOS_COUNTS_FIXTURE_UI:"1"};
  await withWorkspaceBrowser(t,{path:"/workspaces/inventory/counts",flags,...config},async(fixture,open)=>{
    const start=await open(await fixture.session());
    const a=await seed(fixture,config,"Tenant A",new URL(start.url()).origin);
    await a.post({quantity:"10"}).expect(201);
    const errors=[];
    const setupPage=async actor=>{
      const page=await open(actor);
      page.setDefaultTimeout(14000);
      page.on("pageerror",error=>errors.push(error.message));
      await page.emulateMedia({reducedMotion:"reduce"});
      return page;
    };
    const button=(page,name)=>page.getByRole("button",{name,exact:true});
    const title=(page,name)=>page.getByRole("heading",{name,exact:true});
    const confirm=async(page,name,accept=true)=>{
      const action=button(page,name);
      await action.click({trial:true});
      await action.focus();
      assert.ok(await action.evaluate(el=>el.matches(":focus")));
      await Promise.all([page.waitForEvent("dialog").then(d=>accept?d.accept():d.dismiss()),action.press("Enter")]);
    };
    const capture=async(page,role)=>{
      for(const width of [1920,1440,1280,768,390,320]){
        await page.setViewportSize({width,height:900});
        assert.ok(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),"Reflow "+width+" "+role);
        if(process.env.M0308_EVIDENCE_DIR && [1440,768,390].includes(width))
          await page.screenshot({path:resolve(process.env.M0308_EVIDENCE_DIR,role+"-"+width+".png"),fullPage:true});
      }
    };
    const owner=await setupPage(a.session);
    await button(owner,"Start a count").click();
    const [options]=await Promise.all([
      owner.waitForResponse(r=>r.url().includes("/inventory/count-options?")),
      owner.getByLabel("Stock location").selectOption(a.position.locationId)
    ]);
    assert.equal(options.status(),200,await options.text());
    await owner.getByRole("combobox",{name:/^Counter/}).selectOption(a.counter);
    await owner.getByLabel("BOWL (KG)",{exact:true}).check();
    await button(owner,"Assign count").click();
    await title(owner,"Counting").waitFor();
    await capture(owner,"owner");
    const counter=await setupPage(a.first);
    await button(counter,"Open count").click();
    await title(counter,"Counting").waitFor();
    const quantity=counter.getByLabel("BOWL (KG)",{exact:true});
    assert.equal(await quantity.inputValue(),"");
    assert.equal(await counter.getByText("Expected",{exact:true}).count(),0);
    await quantity.fill("9");
    const begin=Date.now();
    await button(counter,"Save BOWL").press("Enter");
    await counter.getByText("Quantity saved.",{exact:true}).waitFor();
    t.diagnostic("Counter save to visible status "+(Date.now()-begin)+" ms");
    await capture(counter,"counter");
    await counter.reload();
    await button(counter,"Open count").click();
    assert.equal(await quantity.inputValue(),"9");
    await confirm(counter,"Submit count",false);
    await confirm(counter,"Submit count");
    await title(counter,"Awaiting review").waitFor();
    const reviewer=await setupPage(a.manager);
    await button(reviewer,"Open count").click();
    await title(reviewer,"Awaiting review").waitFor();
    await capture(reviewer,"reviewer");
    await button(reviewer,"Approve and post").click({trial:true});
    await a.post({operation:"ISSUE",quantity:"2",expectedVersion:1,reference:"SALE-1"}).expect(201);
    await confirm(reviewer,"Approve and post");
    await reviewer.getByRole("alert").filter({hasText:"Stock or review details changed"}).waitFor();
    await button(reviewer,"Refresh counts").click();
    await reviewer.getByText("Stock moved during this round.",{exact:false}).waitFor();
    await confirm(reviewer,"Request recount");
    await title(reviewer,"Counting").waitFor();
    await button(counter,"Refresh counts").click();
    await quantity.waitFor();
    assert.equal(await quantity.inputValue(),"");
    await quantity.fill("7");
    await button(counter,"Save BOWL").press("Enter");
    await counter.getByText("Quantity saved.",{exact:true}).waitFor();
    await confirm(counter,"Submit count");
    await title(counter,"Awaiting review").waitFor();
    await button(reviewer,"Refresh counts").click();
    await button(reviewer,"Approve and post").click({trial:true});
    await reviewer.context().setOffline(true);
    await reviewer.getByText(/Offline[.]/).waitFor();
    assert.ok(await button(reviewer,"Approve and post").isDisabled());
    await reviewer.context().setOffline(false);
    await button(reviewer,"Approve and post").click({trial:true});
    await reviewer.route("**/inventory/counts/*/approve",async route=>{await route.fetch();await route.abort();},{times:1});
    await confirm(reviewer,"Approve and post");
    await button(reviewer,"Retry same request").click();
    await title(reviewer,"Posted").waitFor();
    await reviewer.getByText("Stock journal corrections recorded.",{exact:true}).waitFor();
    assert.equal((await a.read().expect(200)).body.items[0].onHand,"7");
    const movements=(await fixture.db.query("SELECT reference FROM stock_movements ORDER BY version")).rows.map(r=>r.reference);
    assert.equal(movements.length,3);
    assert.equal(movements[1],"SALE-1");
    assert.match(movements[2],/^COUNT\//);
    await button(owner,"Refresh counts").click();
    await title(owner,"Posted").waitFor();
    await owner.getByRole("link",{name:"View stock movement",exact:true}).click();
    await owner.getByText(movements[2],{exact:false}).first().waitFor();
    await owner.getByText("Count correction -1 KG / Balance 7",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    t.diagnostic("Two count rounds, 3 roles, 6 widths each, offline, stale approval, cancelled submit, and lost approval response.");
  });
});
