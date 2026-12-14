import { notFound } from "next/navigation";
import { Onboarding } from "./onboarding";

export default function OnboardingPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_ONBOARDING_FIXTURE_UI !== "1") notFound();
  return <Onboarding importsEnabled={process.env.BUSINESSOS_IMPORTS_FIXTURE_UI === "1"} />;
}
