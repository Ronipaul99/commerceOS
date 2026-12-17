import type { Metadata } from "next";
import Link from "next/link";
import { OwnerGoogleConflict, OwnerSignIn } from "../owner-auth";
import businessOsMark from "./businessos-mark.svg";
import { OwnerAuthPanel } from "./panel";
import styles from "./sign-in.module.css";

export const metadata: Metadata = {
  title: "Sign in | BusinessOS",
  icons: { icon: { url: businessOsMark.src, type: "image/svg+xml" } },
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const { result } = await searchParams;
  const stageGoogleOnly = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1";
  const stagePassword = process.env.BUSINESSOS_STAGE_PASSWORD_AUTH === "1";
  if (stageGoogleOnly && stagePassword && result === "existing-account") return <OwnerGoogleConflict />;
  if (stageGoogleOnly && result === "retry") return (
    <OwnerAuthPanel title="Google sign-in couldn’t be completed"
      description="Choose the Google account invited to BusinessOS staging when you try again." legal>
      <div className={styles.form}>
        {stagePassword && <div className={styles.accountConflict}>
          <p><strong>Already have an account?</strong> Sign in using the method you used to create it.</p>
          <p>If you signed up with email and password, use those details on the sign-in page.</p>
        </div>}
        <Link className={styles.submit} data-ads-button="" data-variant="primary" href="/sign-in">Back to sign-in</Link>
        <Link className={styles.secondary} data-ads-button="" href="/register">Go to signup</Link>
      </div>
    </OwnerAuthPanel>
  );
  const localPassword = process.env.BUSINESSOS_OWNER_AUTH_FIXTURE_UI === "1"
    && process.env.BUSINESSOS_LOCAL_PASSWORD_AUTH === "1";
  return <OwnerSignIn mode="LOGIN" stageGoogleOnly={stageGoogleOnly}
    passwordAuth={stageGoogleOnly ? stagePassword : localPassword}
    openWorkspaceList={!stageGoogleOnly && process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1"}
    passwordAdded={result === "password-added"} />;
}
