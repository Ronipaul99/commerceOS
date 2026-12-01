import { notFound } from "next/navigation";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export default function OwnerAuthLayout({ children }: { children: ReactNode }) {
  if (process.env.BUSINESSOS_OWNER_AUTH_FIXTURE_UI !== "1") notFound();
  return children;
}
