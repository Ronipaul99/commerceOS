import { notFound } from "next/navigation";
import { ImportCenter } from "./import-center";

export default async function ImportCenterPage({ searchParams }: { searchParams: Promise<{ job?: string | string[] }> }) {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_IMPORTS_FIXTURE_UI !== "1") notFound();
  const { job } = await searchParams;
  return <ImportCenter initialJob={typeof job === "string" && /^[a-f0-9-]{36}$/.test(job) ? job : undefined}
    commitEnabled={process.env.BUSINESSOS_IMPORT_COMMIT_FIXTURE_UI === "1"} />;
}
