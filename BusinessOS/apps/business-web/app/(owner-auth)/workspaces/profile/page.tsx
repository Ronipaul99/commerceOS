import { notFound } from "next/navigation";
import { BusinessProfile } from "./profile";

export default function BusinessProfilePage() {
  if (process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1" || process.env.BUSINESSOS_PROFILE_FIXTURE_UI !== "1") notFound();
  return <BusinessProfile />;
}
