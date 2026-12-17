import { notFound } from "next/navigation";
import { ScreenReview } from "./review";

export default function ReviewPage() {
  if (process.env.BUSINESSOS_UI_REVIEW !== "1" || process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" ||
      process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1") notFound();
  return <ScreenReview />;
}
