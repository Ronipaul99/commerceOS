import { ConflictException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { delta } from "../audit-history/capture.js";
import type { AuditCapture, AuditFact } from "../audit-history/capture.js";
import { requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import type { FixtureExportProjection } from "../import-commit/export-projection.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import { id, unavailable } from "./model.js";
import type { DecisionCode, MerchantAuthority, PrivacyStatus, PrivacyType, Scope } from "./model.js";

type Input = { type: PrivacyType; customerId: string | null };
type Case = { id: string; type: PrivacyType; status: PrivacyStatus; version: number; created_at: Date; updated_at: Date;
  assessed_at: Date | null; decision_code: DecisionCode | null; customer_id: string | null; policy_revision: number | null;
  fingerprint: string; cursor_time: string };

const open = (status: PrivacyStatus) => status !== "WITHDRAWN" && status !== "CLOSED_NO_ACTION";
const view = (record: Case) => ({ id: record.id, type: record.type, status: record.status, version: record.version,
  createdAt: record.created_at.toISOString(), updatedAt: record.updated_at.toISOString(),
  decisionCode: record.decision_code, assessedAt: record.assessed_at?.toISOString() ?? null });
const columns = "id,type,status,version,created_at,updated_at,assessed_at,decision_code,customer_id,policy_revision,fingerprint";
const closed = () => new ConflictException({ code: "PRIVACY_CASE_CLOSED", message: "This request is closed." });

export class MerchantPrivacy {
  constructor(private readonly identity: OwnerIdentity, private readonly authority: MerchantAuthority,
    private readonly source: FixtureExportProjection, private readonly audit: AuditCapture) {}

  list(scope: Scope, limit: number, cursor?: string) {
    return this.authority.run(scope, "privacyAllowed", "read", async (tx, a) => {
      const page = await this.authority.page<Case>(tx, a, "privacy_requests", columns, limit, cursor);
      return { items: page.rows.map(view), nextCursor: page.nextCursor };
    });
  }

  create(scope: Scope, input: Input, key: string, requestId: string) {
    return this.authority.run(scope, "privacyAllowed", "write", async (tx, a) => {
      const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
      const { rows: [previous] } = await tx.query<Case>("SELECT " + columns + " FROM privacy_requests WHERE tenant_id=$1"
        + " AND requester_membership_id=$2 AND idempotency_key=$3", [a.tenant, a.actor.memberId, key]);
      if (previous) { requireMatchingFingerprint(previous.fingerprint, fingerprint); return view(previous); }
      if (input.customerId && !await this.source.customersExist(tx, a.tenant, input.customerId)) throw unavailable();
      const { rows: [record] } = await tx.query<Case>("INSERT INTO privacy_requests(tenant_id,id,requester_membership_id,"
        + "requester_user_id,type,customer_id,idempotency_key,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING " + columns,
      [a.tenant, randomUUID(), a.actor.memberId, a.actor.userId, input.type, input.customerId, key, fingerprint]);
      await this.record(tx, a.tenant, record!, null, a.actor, requestId);
      return view(record!);
    });
  }

  withdraw(scope: Scope, request: string, match: unknown, requestId: string) {
    return this.authority.run(scope, "privacyAllowed", "write", async (tx, a) => {
      const { rows: [previous] } = await tx.query<Case>("SELECT " + columns + " FROM privacy_requests"
        + " WHERE tenant_id=$1 AND id=$2 AND requester_membership_id=$3 FOR UPDATE", [a.tenant, request, a.actor.memberId]);
      if (!previous) throw unavailable();
      requireCurrentVersion(match, previous.version);
      if (!open(previous.status)) throw closed();
      const { rows: [record] } = await tx.query<Case>("UPDATE privacy_requests SET status='WITHDRAWN',version=version+1,"
        + " updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2 RETURNING " + columns, [a.tenant, request]);
      await this.record(tx, a.tenant, record!, previous.status, a.actor, requestId);
      return view(record!);
    });
  }

  // Only the synthetic composition exposes this internal port. The policy verifies a separately issued operator/case grant.
  assess(operator: string, tenant: string, request: string, match: unknown, requestId: string, closeWithoutAction = false) {
    id(operator, "operator");
    id(tenant, "tenant");
    id(request, "request");
    if (this.identity.stageGoogleOnly || !this.authority.policy.privacyAllowed(tenant)) throw unavailable();
    return this.identity.db.transaction(async tx => {
      await tx.query("SET LOCAL statement_timeout='3000ms'");
      await tx.query("SET LOCAL lock_timeout='1500ms'");
      const { rows: [previous] } = await tx.query<Case>("SELECT " + columns + " FROM privacy_requests"
        + " WHERE tenant_id=$1 AND id=$2 FOR UPDATE", [tenant, request]);
      const grant = await this.authority.policy.assess(tx, operator, tenant, request);
      const { rows: [clock] } = await tx.query<{ now: Date }>("SELECT clock_timestamp() AS now");
      if (!previous || !grant || grant.tenant !== tenant || grant.customerId !== previous.customer_id
          || !clock || !(+grant.expiresAt > +clock.now) || !Number.isSafeInteger(grant.policyRevision)
          || grant.policyRevision < (previous.policy_revision ?? 1) || !this.authority.policy.privacyAllowed(tenant)) throw unavailable();
      requireCurrentVersion(match, previous.version);
      if (!open(previous.status)) throw closed();
      const verified = grant.subjectVerified
        && (!previous.customer_id || await this.source.customersExist(tx, tenant, previous.customer_id));
      const held = grant.holdActive && (previous.type === "ERASURE" || previous.type === "WORKSPACE_CLOSURE");
      if (closeWithoutAction && (!verified || held)) {
        throw new ConflictException({ code: "PRIVACY_REVIEW_BLOCKED", message: "The request requires further review." });
      }
      const status = !verified ? "AWAITING_VERIFICATION" : held ? "RETENTION_HOLD" : closeWithoutAction ? "CLOSED_NO_ACTION" : "AWAITING_POLICY";
      const decisions: Record<typeof status, DecisionCode> = { AWAITING_VERIFICATION: "VERIFICATION_REQUIRED",
        RETENTION_HOLD: "ACTIVE_RETENTION_HOLD", CLOSED_NO_ACTION: "NO_ACTION", AWAITING_POLICY: "POLICY_REQUIRED" };
      const { rows: [record] } = await tx.query<Case>("UPDATE privacy_requests SET status=$3,decision_code=$4,policy_revision=$5,"
        + " assessed_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING " + columns,
      [tenant, request, status, decisions[status], grant.policyRevision]);
      await this.record(tx, tenant, record!, previous.status, { kind: "SUPPORT", operatorId: operator, caseId: request }, requestId);
      return view(record!);
    });
  }

  private record(tx: Sql, tenant: string, row: Case, previous: PrivacyStatus | null, actor: AuditFact["actor"], requestId: string) {
    return this.audit.append(tx, { tenantId: tenant, branchId: null, resourceId: row.id, actor,
      action: actor.kind === "SUPPORT" ? "PRIVACY_REQUEST_ASSESSED" : "PRIVACY_REQUEST_CHANGED", sourceVersion: row.version,
      requestId, reason: actor.kind === "SUPPORT" ? "RETENTION_ASSESSMENT" : "PRIVACY_STATUS",
      changes: [...delta("status", previous, row.status), ...delta("version", row.version === 1 ? null : row.version - 1, row.version)] });
  }
}
