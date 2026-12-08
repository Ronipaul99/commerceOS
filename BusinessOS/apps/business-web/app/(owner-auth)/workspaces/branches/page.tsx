import { notFound } from "next/navigation";
import { BranchSettings } from "./settings";

export default function BranchSettingsPage() {
  if (process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1" || process.env.BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI !== "1") notFound();
  return <BranchSettings />;
}
