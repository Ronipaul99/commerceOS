import assert from "node:assert/strict";
import { test } from "node:test";
import { cartonBars } from "../../apps/business-web/app/(owner-auth)/workspaces/purchase-orders/carton-bars.ts";

test("PO-BC04-D Code 128 B fixed vector with checksum 77 and two quiet zones",()=>{
  const {width,bars}=cartonBars("AMB-"+"0".repeat(20));
  assert.equal(width,319);
  assert.equal(bars[0].x,10);
  assert.equal(bars.at(-1).x+bars.at(-1).width,width-10);
  const widths=bars.map(({x,width},i)=>String(width)+(bars[i+1]?bars[i+1].x-x-width:"")).join("");
  assert.equal(widths,"211214111323113123131123122132"+"123122".repeat(20)+"4131112331112");
  assert.throws(()=>cartonBars("AMV-"+"0".repeat(20)));
});
