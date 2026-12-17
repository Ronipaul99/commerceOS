import { URLSearchParams } from "node:url";
import { randomBytes } from "node:crypto";
import { seed as catalog, setup as pricing } from "../pricing/fixture.mjs";
export { origin, api } from "../pricing/fixture.mjs";

export function setup() {
  const units = new Map(), allowed = new Set();
  const inventory = { key: randomBytes(32), enabled: tenant => allowed.has(tenant),
    unitFor: (tenant,id) => units.get(tenant+id) };
  return { ...pricing(), inventory, units, allowed };
}

export async function seed(fixture, config, name, url) {
  const a = await catalog(fixture,config,name,url);
  const { db } = fixture;
  config.allowed.add(a.tenantId);
  config.units.set(a.tenantId+a.id,{ unit:"KG",scale:3 });
  config.units.set(a.tenantId+a.second,{ unit:"EA",scale:0 });
  await db.query("UPDATE catalog_variants SET one_piece=true WHERE tenant_id=$1 AND id=$2",[a.tenantId,a.second]);
  await db.query("INSERT INTO fixture_tenant(id,label) VALUES($1,$2)",[a.tenantId,name]);
  await db.query("INSERT INTO fixture_branch(id,tenant_id,code) SELECT id,tenant_id,code FROM branches WHERE tenant_id=$1",[a.tenantId]);
  const positions = (await db.query('SELECT id AS "branchId",primary_location_id AS "locationId" FROM branches WHERE tenant_id=$1 ORDER BY code DESC',[a.tenantId])).rows;
  const position = { ...positions[0],variantId:a.id };
  const query = new URLSearchParams(position).toString();
  const post = (changes={},key) => a.send("post","inventory/movements",{...position,operation:"RECEIPT",
    expectedVersion:0,reference:"RCV-1",quantity:"1.250",...changes},undefined,key);
  return {...a,position,positions,post,query,read:()=>a.send("get","inventory/balances?"+query)};
}
