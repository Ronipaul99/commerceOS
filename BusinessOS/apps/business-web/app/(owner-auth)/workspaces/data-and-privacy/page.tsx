import { notFound } from "next/navigation";
import { MerchantData } from "./merchant-data";

export default function MerchantDataPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_MERCHANT_EXPORT_FIXTURE_UI !== "1") notFound();
  return <MerchantData />;
}
