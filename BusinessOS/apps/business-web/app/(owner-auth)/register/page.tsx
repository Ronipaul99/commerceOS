import type { Metadata } from "next";
import { OwnerSignIn } from "../owner-auth";
import businessOsMark from "../sign-in/businessos-mark.svg";

export const metadata: Metadata = {
  title: "Create an account | BusinessOS",
  icons: { icon: { url: businessOsMark.src, type: "image/svg+xml" } },
};

export default async function Register({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  const stageGoogleOnly = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1";
  return <OwnerSignIn mode={!stageGoogleOnly && step === "verify-email" ? "CONFIRM_GOOGLE_EMAIL" : "REGISTER"}
    stageGoogleOnly={stageGoogleOnly} googleSignup={stageGoogleOnly && step === "google"}
    stagePassword={stageGoogleOnly && process.env.BUSINESSOS_STAGE_PASSWORD_AUTH === "1"} />;
}
