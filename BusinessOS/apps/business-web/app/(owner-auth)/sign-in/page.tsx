import type { Metadata } from "next";
import { OwnerSignIn } from "../owner-auth";
import businessOsMark from "./businessos-mark.svg";

export const metadata: Metadata = {
  title: "Sign in | BusinessOS",
  icons: { icon: { url: businessOsMark.src, type: "image/svg+xml" } },
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const { result } = await searchParams;
  return <OwnerSignIn mode="LOGIN" stageGoogleOnly={process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1"}
    stagePassword={process.env.BUSINESSOS_STAGE_PASSWORD_AUTH === "1"} googleRetry={result === "retry"}
    passwordAdded={result === "password-added"} />;
}
