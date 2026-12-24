import { notFound } from "next/navigation";
import { PurchaseOrders } from "./orders";

export default function PurchasePage() {
  const env=process.env;
  if (env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1" ||
    env.BUSINESSOS_SUPPLIERS_FIXTURE_UI!=="1" || env.BUSINESSOS_PURCHASE_ORDERS_FIXTURE_UI!=="1") notFound();
  return <PurchaseOrders/>;
}
