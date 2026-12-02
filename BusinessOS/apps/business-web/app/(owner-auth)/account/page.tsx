import { OwnerAccount } from "../owner-auth";

export default function Account() {
  return <OwnerAccount workspacesEnabled={process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1"}
    stageGoogleOnly={process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1"} />;
}
