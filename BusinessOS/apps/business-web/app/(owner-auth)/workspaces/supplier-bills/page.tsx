import { notFound } from "next/navigation";
import { SupplierBills } from "./bills";

export default function SupplierBillsPage() {
  const env=process.env;
  if (env.BUSINESSOS_SUPPLIER_BILLS_FIXTURE_UI!=="1" || env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1" ||
    env.BUSINESSOS_SUPPLIERS_FIXTURE_UI!=="1" || env.BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI!=="1" ||
    env.BUSINESSOS_INVENTORY_FIXTURE_UI!=="1" || env.BUSINESSOS_ADJUSTMENTS_FIXTURE_UI!=="1" ||
    env.BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI!=="1") notFound();
  return <SupplierBills/>;
}
