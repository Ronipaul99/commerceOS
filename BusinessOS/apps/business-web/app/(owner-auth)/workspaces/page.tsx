import { notFound } from "next/navigation";
import { Workspaces } from "./workspaces";

export default async function WorkspacesPage({ searchParams }: { searchParams: Promise<{ entry?: string }> }) {
  const { entry } = await searchParams;
  const stagePilot = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" && process.env.BUSINESSOS_STAGE_ROLE_PILOT === "1";
  if (!stagePilot && process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1") notFound();
  const fixture = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH !== "1" && !stagePilot;
  return <Workspaces stagePilot={stagePilot} reviewEnabled={fixture && process.env.BUSINESSOS_UI_REVIEW === "1"}
    onboardingEnabled={fixture && process.env.BUSINESSOS_ONBOARDING_FIXTURE_UI === "1"} setupEntry={entry === "setup"} />;
}
