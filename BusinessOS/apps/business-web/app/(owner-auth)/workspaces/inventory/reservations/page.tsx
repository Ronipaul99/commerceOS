import { notFound } from "next/navigation";
import { StockHolds } from "./stock-holds";

export default function ReservationsPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1"
    || process.env.BUSINESSOS_INVENTORY_FIXTURE_UI!=="1" || process.env.BUSINESSOS_RESERVATIONS_FIXTURE_UI!=="1") notFound();
  return <StockHolds adjustments={process.env.BUSINESSOS_ADJUSTMENTS_FIXTURE_UI==="1"} />;
}
