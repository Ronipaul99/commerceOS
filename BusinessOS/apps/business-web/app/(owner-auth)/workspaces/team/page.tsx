import { notFound } from "next/navigation";
import { Team } from "./team";

export default function TeamPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_EMPLOYEES_FIXTURE_UI !== "1") notFound();
  return <Team />;
}
