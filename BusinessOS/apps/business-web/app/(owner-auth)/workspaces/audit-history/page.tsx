import { notFound } from "next/navigation";
import { AuditHistory } from "./history";

export default function AuditHistoryPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_AUDIT_HISTORY_FIXTURE_UI !== "1") notFound();
  return <AuditHistory />;
}
