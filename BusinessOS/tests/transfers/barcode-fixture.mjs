import { seed } from "./fixture.mjs";

export async function labelledTransfer(fixture, config, origin) {
  const a = await seed(fixture, config, "Tenant B", origin);
  const { rows: [product] } = await fixture.db.query(
    "UPDATE catalog_variants SET barcode=CASE WHEN id=$2 THEN '00017' ELSE '00018' END " +
    "WHERE tenant_id=$1 AND id IN ($2,$3) RETURNING product_id", [a.tenantId, a.id, a.second]);
  await a.send("put", "catalog/products/" + product.product_id + "/barcodes",
    { variantId: a.id, aliases: ["Alt+7"] }, 2).expect(200);
  await a.post({ quantity: "10" }).expect(201);
  return a;
}
