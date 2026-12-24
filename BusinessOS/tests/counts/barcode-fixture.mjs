import { seed } from "./fixture.mjs";

export async function barcodeCount(fixture, config, origin, { dual = false, measured = false } = {}) {
  const a = await seed(fixture, config, "Tenant A", origin, dual);
  const { rows: [product] } = await fixture.db.query(
    "UPDATE catalog_variants SET barcode=CASE WHEN id=$2 THEN '00017' ELSE '00018' END " +
    "WHERE tenant_id=$1 AND id IN ($2,$3) RETURNING product_id", [a.tenantId, a.id, a.second]);
  await a.send("put", "catalog/products/" + product.product_id + "/barcodes",
    { variantId: a.id, aliases: ["Alt+7"] }, 2).expect(200);
  config.units.set(a.tenantId + a.id, { unit: "EA", scale: 0 });
  if (measured) {
    await fixture.db.query("UPDATE catalog_variants SET one_piece=false WHERE tenant_id=$1 AND id=$2",
      [a.tenantId, a.second]);
    config.units.set(a.tenantId + a.second, { unit: "KG", scale: 3 });
  }
  await a.post({ quantity: "17" }).expect(201);
  const id = (await a.create({ mode: "FULL", variantIds: undefined }).expect(201)).body.countId;
  const line = (await a.detail(id).expect(200)).body.lines.find(item => item.sku === "BOWL");
  return { a, id, line };
}
