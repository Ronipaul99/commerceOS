import { notFound } from "next/navigation";
import { ImportCommitPanel } from "./commit-panel";

const reference = (value: string | string[] | undefined) =>
  typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value) ? value : undefined;

export default async function ImportCommitPage({ searchParams }: { searchParams: Promise<{ job?: string | string[]; receipt?: string | string[] }> }) {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_IMPORTS_FIXTURE_UI !== "1" || process.env.BUSINESSOS_IMPORT_COMMIT_FIXTURE_UI !== "1") notFound();
  const query = await searchParams;
  const job = reference(query.job), receipt = reference(query.receipt);
  if (!job && !receipt) notFound();
  return <ImportCommitPanel jobId={job} initialReceipt={receipt} />;
}
