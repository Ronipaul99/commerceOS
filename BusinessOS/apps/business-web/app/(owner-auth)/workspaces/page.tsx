import { notFound } from "next/navigation";
import { Workspaces } from "./workspaces";

export default function WorkspacesPage() {
  if (process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1") notFound();
  return <Workspaces />;
}
