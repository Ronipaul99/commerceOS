import { notFound } from "next/navigation";
import { Quotations } from "./quotations";

export default function QuotationsPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
    || process.env.BUSINESSOS_QUOTATIONS_FIXTURE_UI !== "1") notFound();
  return <Quotations followups={process.env.BUSINESSOS_ENQUIRIES_FIXTURE_UI==="1"}/>;
}

