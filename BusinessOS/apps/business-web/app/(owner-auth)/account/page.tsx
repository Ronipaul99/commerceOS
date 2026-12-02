import { OwnerAccount } from "../owner-auth";

export default function Account() {
  return <OwnerAccount workspacesEnabled={process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1"} />;
}
