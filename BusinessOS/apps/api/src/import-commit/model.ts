import { ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Kind } from "../imports/input.js";
import type { ImportIssue, PreviewRow } from "../imports/validation.js";

export const policies = ["ALL_ROWS", "ELIGIBLE_ROWS_ONLY"] as const;
export type Policy = typeof policies[number];
export type State = "QUEUED" | "PREPARING" | "FAILED_RETRYABLE" | "FAILED_NEEDS_REVIEW" | "COMMITTED"
  | "COMMITTED_WITH_EXCLUSIONS" | "CANCELLED" | "REVERSED";
export const rowStates = ["PENDING", "PREPARED", "EXCLUDED", "POSTED", "REVERSED"] as const;
export type RowState = typeof rowStates[number];
export type Receipt = {
  tenant_id: string; id: string; source_job_id: string; branch_id: string | null; kind: Kind;
  actor_membership_id: string; actor_user_id: string; preview_version: number; mapping_version: number;
  source_digest: string; review_version: string; policy: Policy; status: State; version: number;
  approved_count: number; excluded_count: number; prepared_count: number; posted_count: number; reversed_count: number;
  approved_at: Date; expires_at: Date; completed_at: Date | null; error_code: string | null;
  generation: number; attempts: number;
};
export type Draft = { draft: Record<string, string>; preview: PreviewRow };
export type CommitRow = {
  row_number: number; status: RowState; issues: ImportIssue[]; payload: Buffer | null;
  row_hash: string | null; destination_id: string | null; movement_id: string | null;
};
export type Write = { key: string; version: number; requestId?: string };
export type Decision = { reviewVersion: string; policy: Policy; excludedCount: number };
export const terminal = (state: State) => state === "COMMITTED" || state === "COMMITTED_WITH_EXCLUSIONS";
export const active = (state: State) => state === "QUEUED" || state === "PREPARING";

export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export const versionConflict = () => new ConflictException({ code: "VERSION_CONFLICT",
  message: "Import changed. Reload its current review or receipt." });
export class CommitRejected extends Error {
  constructor(readonly code: string) { super(code); }
}
