import { createRequire } from "node:module";
import { URL } from "node:url";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { merchant,supplier } from "../suppliers/fixture.mjs";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";

const request=createRequire(new URL("../../apps/api/package.json",import.meta.url))("supertest");
export const origin="https://purchase.example.test";
export function setup(reviewFromMinor="1050") {
  const denied=new Set();
  return {supplierAccess:()=>true,denied,purchasePolicy:{
    unitFor:()=>({unit:"EA",scale:0}),
    authorize:(_,member)=>({version:1,reviewFromMinor,canApprove:!denied.has(member)}),
  }};
}

export async function seed(f,name="Tenant A") {
  const {db,app}=f;
  await db.query(await readFile("scripts/local/local-outbox-fixture.sql","utf8"));
  const {tenant,owner,branches}=await merchant(f,name);
  const checker=await f.session();
  const checkerId=await seedBrowserMember(f,tenant,checker,"OWNER");
  const member=await f.session();
  await seedBrowserMember(f,tenant,member,"MEMBER");
  const category=randomUUID(),product=randomUUID(),variantId=randomUUID();
  await db.query("INSERT INTO catalog_taxonomies(tenant_id,revision,presets) VALUES($1,2,'[]')",[tenant]);
  await db.query("INSERT INTO catalog_taxonomy_categories(tenant_id,id,slug,tree_path,definition) VALUES($1,$2,'stock',$3,'{}')",[tenant,category,"/"+category]);
  await db.query("INSERT INTO catalog_products(tenant_id,id,category_id,name,tags,status,version) VALUES($1,$2,$3,'Box','{}','ACTIVE',2)",[tenant,product,category]);
  await db.query("INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,status,one_piece,attributes) VALUES($1,$2,$3,'BOX','Packing box','ACTIVE',false,'{}')",[tenant,variantId,product]);
  await db.query("INSERT INTO pricing_policies VALUES($1,1,'INR',2,'HALF_EVEN',NULL,'fixture',now())",[tenant]);
  const call=(actor,path="",body,version,key=randomUUID(),prefix="purchase-orders")=>{
    const op=request(app.getHttpServer())[body?"post":"get"]("/api/v1/"+prefix+path)
      .set("Origin",new URL(f.identity.issuer).origin).set("X-Forwarded-Proto","https").set("X-Workspace-Context-Version","2");
    if (actor) op.set("Cookie",actor.cookie).set("X-CSRF-Token",actor.csrf);
    if (version) op.set("If-Match",'"'+version+'"');
    if (body) op.set("Idempotency-Key",key).send(body);
    return op;
  };
  const {body:vendor}=await call(owner,"",supplier(branches[0]),undefined,undefined,"suppliers").expect(201);
  const draft={branchId:branches[0],supplierId:vendor.id,supplierVersion:1,policyVersion:1,pricingVersion:1,
    expectedDate:"2027-01-15",shipping:"Deliver to West",shippingMinor:"30",
    lines:[{variantId,quantity:"10",unitCostMinor:"100",taxMinor:"20",taxNote:"Quoted tax"}]};
  return {tenant,branches,owner,checker,checkerId,member,variantId,call,draft};
}
