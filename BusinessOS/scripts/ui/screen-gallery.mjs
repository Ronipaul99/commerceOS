import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import process from "node:process";

const root = "UI-Screens/product-ui";
const screens = JSON.parse(readFileSync("apps/business-web/app/(owner-auth)/ui-review/screens.json","utf8"));
const source = {
  "my-account":"M02.01", "manage-workspaces":"M02.02", "workspace-switcher":"M02.02", collapsed:"M02.02",
  "account-menu":"M02.01", "branch-menu":"M02.03", "create-menu":"M02.02", notifications:"M03.10",
  "add-product":"M03.02", "product-ready":"M03.02", "product-variants":"M03.02", variants:"M03.02", "add-variant":"M03.02",
  pricing:"M03.04", gallery:"M03.03", receipt:"M03.05", "stock-history":"M03.05", "hold-details":"M03.06",
  "release-confirmation":"M03.06", reservations:"M03.06", owner:"M03.07", manager:"M03.07", "report-damage":"M03.07",
  "import-preview":"M02.07", "import-review":"M02.08", "import-receipt":"M02.08",
  workspace:"M02.02", "stock-alert":"M03.10", "draft-workspace":"M02.02 M02.06", onboarding:"M02.06",
  drawer:"M02.02", search:"M02.02", categories:"M03.01", products:"M03.02",
  "product-detail":"M03.02 M03.03 M03.04", inventory:"M03.05", monitor:"M03.10",
  "stock-holds":"M03.06", "stock-counts":"M03.08", "stock-adjustments":"M03.07",
  "stock-transfers":"M03.09", "transfer-request":"M03.09", imports:"M02.07", profile:"M02.05",
  branches:"M02.03", team:"M02.09", roles:"M02.04", "audit-history":"M02.10", privacy:"M02.11",
};
const pages = {
  "Daily work": { workspace:"Overview", "stock-alert":"Low stock alert", "draft-workspace":"Draft setup",
    onboarding:"Guided onboarding", drawer:"Mobile navigation", search:"Find a page" },
  "Workspace and account controls": { "my-account":"Account security", "manage-workspaces":"Manage workspaces", "workspace-switcher":"Switch workspace",
    collapsed:"Collapsed sidebar", "create-menu":"Create", "branch-menu":"Branch stock views", notifications:"Notifications", "account-menu":"Account menu" },
  "Create and maintain a product": { "add-product":"Add product", "product-ready":"Ready to create draft", variants:"Variants", "add-variant":"Add variant",
    pricing:"Variant pricing", gallery:"Product images" },
  "Stock actions": { receipt:"Receive stock", "stock-history":"Movement history", "hold-details":"Hold details",
    "report-damage":"Report damage", owner:"Adjustment awaiting review", manager:"Manager review" },
  "Import a spreadsheet": { imports:"Upload", "import-preview":"Check data", "import-review":"Review and approve", "import-receipt":"Receipt" },
  "Catalog and stock": { categories:"Catalog categories", products:"Product Catalog", "product-detail":"Product, variants and stock",
    inventory:"Balances and receipts", monitor:"Stock monitoring", "stock-holds":"Holds", "stock-counts":"Stock counts",
    "stock-adjustments":"Adjustments", "stock-transfers":"Transfers", "transfer-request":"Request a transfer" },
  "Business administration": { profile:"Business profile", branches:"Branches and locations",
    team:"Employees", roles:"Roles and permissions", "audit-history":"Audit history", privacy:"Data and privacy" },
};
const escape = text => text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const used = new Set();
function card(path, title, caption) {
  assert.ok(existsSync(join(root, path)),path);
  assert.ok(!used.has(path),path);
  used.add(path);
  return '<a href="'+escape(path)+'"><img loading="lazy" src="'+escape(path)+'" alt=""><strong>'+
    escape(title)+'</strong><small>'+escape(caption)+'</small></a>';
}
function section(title, cards) {
  return '<section><h3>'+escape(title)+'</h3><div>'+cards.join("\n")+'</div></section>';
}
function samples(dir, caption) {
  return readdirSync(join(root,dir)).filter(name=>/^[a-z0-9-]+-\d+\.png$/.test(name) && !used.has(dir+name))
    .map(name=>{
      const key = name.replace(/-\d+\.png$/, "");
      const id = dir==="access/" ? (/^(team|add-employee|employee-directory|offboard|invitation)/.test(key) ? "M02.09" :
        /^(account|register|sign-in|reset|recovery)/.test(key) ? "M02.01" : "") : source[key];
      const title = name.replace(".png","").replaceAll("-"," ").replace(/^./,c=>c.toUpperCase());
      return card(dir+name,title+" px",id ? caption+" / "+id : caption);
    });
}
const html = [`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Amibey BusinessOS | Screen review</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:clamp(16px,4vw,60px);max-width:1540px;background:#f6f8fc;color:#101d33;font:15px/1.55 Inter,Segoe UI,sans-serif}
header{display:flex;gap:12px;align-items:center;flex-wrap:wrap}h1,h2,h3{font-weight:600;letter-spacing:-.02em}h1{font-size:28px;margin-right:auto}h2{margin:38px 0 0}h3{font-size:16px}a{color:#143cca}input{padding:12px 16px;border:1px solid #74839c;border-radius:8px;max-width:100%;font:inherit}div{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:18px}section a{display:block}section a[hidden]{display:none}section a{border:1px solid #dce2ed;background:white;border-radius:12px;overflow:hidden;text-decoration:none;padding-bottom:14px;color:inherit}a:hover{border-color:#224dfa;color:#143cca}img{display:block;width:100%;aspect-ratio:3/2;object-fit:contain;object-position:top;background:#eef2f9;border-bottom:1px solid #dce2ed;margin-bottom:12px}small,strong{display:block;padding:0 14px}small,p{color:#485b79}a:focus-visible,input:focus-visible{outline:3px solid #224dfa;outline-offset:2px}
nav {display:flex;align-items:center;gap:12px 24px;flex-wrap:wrap;background:white;border:1px solid #dce2ed;border-radius:12px;padding:16px}
nav strong {padding:0}nav a {display:inline-flex;align-items:center;min-height:44px}
</style>
<header><h1>Amibey BusinessOS</h1><a href="#references">Design references</a><a href="#preview">Planned screens</a><input id="filter" type="search" aria-label="Filter screenshots" placeholder="Filter by screen or work item"></header>
<p>Choose an image to inspect it at full size. Connected screens use synthetic data. The supplied designs are listed separately.</p>
<nav aria-label="Follow a product"><strong>Follow a product</strong>
<a href="product-detail-1440.png">1. Select a SKU</a>
<a href="inventory-1440.png">2. Check availability</a>
<a href="monitor-1440.png">3. Review low stock</a>
<a href="stock-alert-1440.png">4. See the workspace alert</a></nav>
<h2>Working screens</h2>`];
for (const [label, items] of Object.entries(pages)) {
  html.push(section(label,Object.entries(items).map(([key,title])=>
    card(key + (key==="drawer"?"-390":"-1440")+".png",title,"Connected test / "+source[key]))));
}
html.push(section("Product details, imports and responsive views",samples("", "Connected feature test")));
html.push(section("Account, access and responsive checks",[
  card("../01-home.png","Public home","Earlier capture / unchanged marketing route"),
  ...samples("access/","Access and layout fixture"),
]));
const references = "Final_product_UI_Screens/";
const supplied = readdirSync(join(root,references)).filter(name=>/\.(png|jpe?g)$/i.test(name)).sort();
const labels = ["Pricing","Product details","Product Catalog","Images","Variants","Create account","Sign in","Recover access","Account security","Manage workspaces","Overview"];
const photos = supplied.filter(name=>name.startsWith("WhatsApp"));
const designs = [
  ["Navigation","M02.02",/Application_Shell|Navigation|Sidebar|Workspace_Switcher|Global_|Branch_Selector|Notification_Panel|Account_Menu/],
  ["Products","M03.02 M03.03 M03.04",/Product|Variant|Initial_Price/],
  ["Employees","M02.09",/Employee|Invitation|Offboard/],
  ["Import Center","M02.07 M02.08",/Spreadsheet|Data_Preview|Review_And_Approve|Import_Receipt/],
  ["Inventory","M03.05 M03.06 M03.07",/Stock|Hold|Damage|Adjustment/],
];
html.push('<h2 id="references">Supplied design references</h2><p>Design examples only. Sample records, entitlements and proposed actions may differ from the working application.</p>');
for (const [group, ids, pattern] of designs) {
  html.push(section(group,supplied.filter(name=>name.endsWith(".png") && pattern.test(name)).map(name=>
    card(references+name,name.slice(3,-4).replaceAll("_"," "),"Reference / "+ids))));
}
assert.equal(photos.length,labels.length);
html.push(section("Catalog, access and workspace references",photos.map((name,i)=>
  card(references+name,labels[i],"Reference / "+(i<5?"M03.02 M03.03 M03.04":i<9?"M02.01":"M02.02")))));
assert.ok(supplied.every(name=>used.has(references+name)));
html.push('<h2 id="preview">Planned screens</h2><p>These are previews. Business actions are disabled.</p>');
for (const group of new Set(screens.map(s=>s.group))) {
  html.push(section(group,screens.filter(s=>s.group===group).map(s=>
    card("planned/"+s.title.toLowerCase().replace(/[^a-z0-9]+/g,"-")+"-1440.png",
      s.title,s.actor+" / "+s.ids.join(", ")))));
}
html.push(section("Responsive previews",samples("planned/", "Preview")));
html.push(`<p id="result" role="status"></p>
<script>
document.querySelector('#filter').addEventListener('input',e=>{
  let count=0
  document.querySelectorAll('section').forEach(group=>{
    group.querySelectorAll('a').forEach(card=>{
      card.hidden=!(group.querySelector('h3').textContent+' '+card.textContent).toLowerCase().includes(e.target.value.toLowerCase().trim())
      if(!card.hidden)count++
    })
    group.hidden=!group.querySelector('a:not([hidden])')
  })
  document.querySelector('#result').textContent=count+' images'
})
</script></html>`);
writeFileSync(join(root,"index.html"),html.join("\n"));
process.stdout.write("Indexed "+used.size+" images.\n");
