import { notFound } from "next/navigation";
import { Inventory } from "./inventory";

export default async function InventoryPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_INVENTORY_FIXTURE_UI !== "1") notFound();
  const transfers=process.env.BUSINESSOS_TRANSFERS_FIXTURE_UI==="1";
  const counts=process.env.BUSINESSOS_COUNTS_FIXTURE_UI==="1";
  const params=await searchParams;
  const {branch,location,variant,reference}=params;
  const scoped=(v:unknown):v is string=>typeof v==="string" && /^[0-9a-f-]{36}$/.test(v);
  const movement=scoped(branch)&&scoped(location)&&scoped(variant)&&typeof reference==="string"&&((process.env.BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI==="1"&&/^GRN\/[0-9A-F-]{36}$/.test(reference))||(counts&&/^COUNT\/[0-9A-F-]{36}$/.test(reference))||(transfers&&/^TRF\/[0-9A-F-]{36}$/.test(reference)))
    ? {branch,location,variant,reference}:undefined;
  const initialVariant=!movement && scoped(variant) && typeof params.revision==="string" && /^\d+$/.test(params.revision)
    ? {variant,revision:Number(params.revision)} : undefined;
  return <Inventory key={initialVariant?.variant} initialVariant={initialVariant} movement={movement} adjustments={process.env.BUSINESSOS_ADJUSTMENTS_FIXTURE_UI==="1"} reservations={process.env.BUSINESSOS_RESERVATIONS_FIXTURE_UI === "1"} />;
}
