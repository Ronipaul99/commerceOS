import {notFound} from "next/navigation";
import {AdjustmentDesk} from "./desk";

export default function AdjustmentsPage(){
  if(process.env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1"
    || process.env.BUSINESSOS_INVENTORY_FIXTURE_UI!=="1" || process.env.BUSINESSOS_ADJUSTMENTS_FIXTURE_UI!=="1")notFound();
  return <AdjustmentDesk/>;
}
