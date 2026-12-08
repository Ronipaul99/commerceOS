import { notFound } from "next/navigation";
import { RoleAdministration } from "./roles";

export default function RolesPage() {
  const stagePilot = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" && process.env.BUSINESSOS_STAGE_ROLE_PILOT === "1";
  const localFixture = process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1" && process.env.BUSINESSOS_ROLE_ADMIN_FIXTURE_UI === "1";
  if (!stagePilot && !localFixture) notFound();
  return <RoleAdministration />;
}
