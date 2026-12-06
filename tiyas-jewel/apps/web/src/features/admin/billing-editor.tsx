"use client";

import { useEffect, useState } from "react";
import {
  billingProfileInputSchema,
  billingProfileResponseSchema,
  type BillingProfile,
  type BillingProfileInput,
} from "@tiyas/shared";
import { useAdminActivity } from "./activity";
import { CmsTabs } from "./cms-tabs";
import { AdminHeading } from "./common";
import { useAdmin } from "./shell";

const emptyProfile: BillingProfileInput = {
  businessName: "",
  registeredAddress: "",
  gstin: "",
  phone: "",
  email: "",
  version: 0,
};

export function BillingEditor({ profile }: { profile: BillingProfile | null }) {
  const { request } = useAdmin();
  const [draft, setDraft] = useState<BillingProfileInput>(
    profile ?? emptyProfile,
  );
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useAdminActivity(busy, "Saving billing details…");

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(
    key: keyof Omit<BillingProfileInput, "version">,
    value: string,
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setMessage("");
    setError("");
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const parsed = billingProfileInputSchema.safeParse(draft);
    if (!parsed.success) {
      const issues = parsed.error.flatten().fieldErrors;
      setError(
        issues.gstin
          ? "Enter a valid 15-character GSTIN."
          : parsed.error.issues[0]!.message,
      );
      return;
    }
    setBusy(true);
    try {
      const { data } = await request("/billing", billingProfileResponseSchema, {
        method: "PUT",
        body: parsed.data,
      });
      if (!data) throw Error("Billing details could not be saved.");
      setDraft(data);
      setDirty(false);
      setMessage(
        "Billing details saved. You can publish product and variant SKUs.",
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Billing details could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-content-editor">
      <AdminHeading
        title="Billing Details"
        description="Manage the supplier information shown on customer receipts."
      />
      <CmsTabs tab="billing" dirty={dirty} />
      {message && (
        <p className="admin-notice" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="admin-panel admin-billing-form"
        aria-label="Supplier billing details"
        aria-busy={busy}
        onSubmit={save}
      >
        <fieldset disabled={busy}>
          <legend>Registered supplier</legend>
          <p className="admin-muted">
            {draft.version
              ? "Fields marked * are required."
              : "Complete the required fields to enable product and variant publishing."}
          </p>
          <div className="admin-form-grid admin-billing-fields">
            <label>
              <span>
                Registered business name <span aria-hidden="true">*</span>
              </span>
              <input
                required
                maxLength={120}
                autoComplete="organization"
                value={draft.businessName}
                onChange={(event) => change("businessName", event.target.value)}
              />
            </label>
            <label>
              <span>
                GSTIN <span aria-hidden="true">*</span>
              </span>
              <input
                required
                minLength={15}
                maxLength={15}
                autoCapitalize="characters"
                spellCheck={false}
                value={draft.gstin}
                onChange={(event) =>
                  change("gstin", event.target.value.toUpperCase())
                }
              />
            </label>
            <label className="admin-field-full">
              <span>
                Registered billing address <span aria-hidden="true">*</span>
              </span>
              <textarea
                required
                rows={3}
                maxLength={400}
                autoComplete="street-address"
                value={draft.registeredAddress}
                onChange={(event) =>
                  change("registeredAddress", event.target.value)
                }
              />
            </label>
            <label>
              Billing phone (optional)
              <input
                type="tel"
                maxLength={30}
                autoComplete="tel"
                value={draft.phone}
                onChange={(event) => change("phone", event.target.value)}
              />
            </label>
            <label>
              Billing email (optional)
              <input
                type="email"
                maxLength={254}
                autoComplete="email"
                value={draft.email}
                onChange={(event) => change("email", event.target.value)}
              />
            </label>
          </div>
          <button className="admin-button" type="submit">
            {busy ? "Saving…" : "Save billing details"}
          </button>
        </fieldset>
      </form>
    </div>
  );
}
