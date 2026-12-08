import { OwnerAccount } from "../owner-auth";

export default async function Account({ searchParams }: { searchParams: Promise<{ password?: string }> }) {
  const { password } = await searchParams;
  return <OwnerAccount workspacesEnabled={process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1"}
    stageGoogleOnly={process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1"}
    stageRolePilot={process.env.BUSINESSOS_STAGE_ROLE_PILOT === "1"}
    passwordLinkEnabled={process.env.BUSINESSOS_STAGE_PASSWORD_LINK === "1"}
    passwordLinkReturn={password === "verify" || password === "retry"} />;
}
