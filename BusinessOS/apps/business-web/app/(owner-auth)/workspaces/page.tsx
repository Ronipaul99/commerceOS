import { notFound } from "next/navigation";
import { Workspaces } from "./workspaces";

export default function WorkspacesPage() {
  const stagePilot = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" && process.env.BUSINESSOS_STAGE_ROLE_PILOT === "1";
  if (!stagePilot && process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1") notFound();
  return <Workspaces stagePilot={stagePilot} reviewEnabled={!stagePilot && process.env.BUSINESSOS_STAGE_GOOGLE_AUTH !== "1" && process.env.BUSINESSOS_UI_REVIEW === "1"} />;
}
