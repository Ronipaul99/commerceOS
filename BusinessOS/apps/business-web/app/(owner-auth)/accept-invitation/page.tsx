import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { AcceptInvitation } from "./accept";

export const metadata: Metadata = { title: "Accept invitation | Amibey BusinessOS", referrer: "no-referrer", robots: { index: false } };

export default function AcceptInvitationPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_EMPLOYEES_FIXTURE_UI !== "1") notFound();
  return <AcceptInvitation />;
}
