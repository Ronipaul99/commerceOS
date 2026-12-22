import { notFound } from "next/navigation";
import { Pipeline } from "./pipeline";

export default function EnquiriesPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
    || process.env.BUSINESSOS_ENQUIRIES_FIXTURE_UI !== "1") notFound();
  return <Pipeline />;
}
