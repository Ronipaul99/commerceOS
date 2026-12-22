import { randomUUID } from "node:crypto";
import { seedBrowserMember } from "../workspaces/browser-fixture.mjs";

export async function merchant(fixture, label) {
  const tenant = randomUUID(), owner = await fixture.session();
  await fixture.db.query("INSERT INTO tenants(id,display_name,status) VALUES($1,$2,'ACTIVE')",[tenant,label]);
  const membership = await seedBrowserMember(fixture,tenant,owner,"OWNER");
  const branches = [randomUUID(),randomUUID()];
  for (const [index, branch] of branches.entries()) {
    await fixture.db.query(`WITH parent AS (
      INSERT INTO branches(id,tenant_id,code,name,primary_location_id,fulfillment_origin_id)
      VALUES($1,$2,$3,$3,$4,$4) RETURNING tenant_id,id)
      INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind)
      SELECT $4,tenant_id,id,'STORE','Store','WAREHOUSE' FROM parent`,
    [branch,tenant,index ? "EAST" : "WEST",randomUUID()]);
  }
  return { tenant, owner, membership, branches };
}

export const supplier = branch => ({
  code: "NORTH", name: "North Supply", branchIds: [branch], status: "ACTIVE",
  contacts: [{name:"Sam",email:"sam@example.test",phone:"+1 555 0123"}],
  paymentTerms: "Due on delivery", leadTimeDays: 3, notes:"Private instructions", taxId:"TEST-ID", bankLast4:"0123",
  confirmDuplicate:false,
});
