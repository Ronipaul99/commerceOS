import { ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import type { MemberActor } from "../audit-history/capture.js";
import { invalid } from "../http/contract.js";
import { equal, mac, uuid } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";

export type Dataset = "CATALOG" | "OPENING_STOCK" | "CUSTOMERS";
export type Format = "CSV" | "JSON";
export type ExportInput = { dataset: Dataset; format: Format; branchId: string | null };
export type JobStatus = "QUEUED" | "RUNNING" | "READY" | "FAILED" | "CANCELLED" | "EXPIRED";
export type ExportError = "EXPORT_LIMIT_EXCEEDED" | "EXPORT_ACCESS_CHANGED" | "EXPORT_UNAVAILABLE";
export type PrivacyType = "ACCESS" | "CORRECTION" | "ERASURE" | "WORKSPACE_CLOSURE";
export type PrivacyStatus = "AWAITING_VERIFICATION" | "AWAITING_POLICY" | "RETENTION_HOLD" | "WITHDRAWN" | "CLOSED_NO_ACTION";
export type DecisionCode = "VERIFICATION_REQUIRED" | "POLICY_REQUIRED" | "ACTIVE_RETENTION_HOLD" | "NO_ACTION";
export type Scope = RequestContext["auth"];
export type Access = { tenant: string; actor: MemberActor; session: string; revision: string };
export type Assessment = { tenant: string; customerId: string | null; expiresAt: Date; subjectVerified: boolean;
  holdActive: boolean; policyRevision: number };
export type MerchantExportPolicy = {
  exportAllowed: (tenant: string) => boolean;
  customerNames: (tenant: string) => boolean;
  privacyAllowed: (tenant: string) => boolean;
  assess: (tx: Sql, operatorId: string, tenantId: string, requestId: string) => Promise<Assessment | undefined>;
  artifactKey: Buffer;
  proofKey: Buffer;
};

export const unavailable = () => new NotFoundException();
export const limited = () => new HttpException({ code: "EXPORT_REQUEST_LIMIT", message: "The request limit was reached. Try again later." }, 429);
export const id = (value: unknown, field = "id") => {
  if (typeof value !== "string" || !uuid.test(value)) invalid(field);
  return value;
};

export const ownerActor = (memberId: string, userId: string): MemberActor => ({ kind: "MEMBER", memberId, userId });

export class MerchantAuthority {
  constructor(private readonly identity: OwnerIdentity, private readonly workspace: WorkspaceService, readonly policy: MerchantExportPolicy) {}

  async owner(tx: Sql, scope: Scope) {
    const owner = await this.workspace.lockOnboarding(tx, scope);
    if (!owner.elevated) throw new ForbiddenException();
    return { tenant: owner.tenantId, actor: ownerActor(owner.membershipId, owner.userId),
      session: scope.principal.identityRef, revision: scope.revision };
  }

  async worker(tx: Sql, access: Access) {
    try {
      await this.owner(tx, { tenantId: access.tenant, membershipId: access.actor.memberId, revision: access.revision,
        principal: { kind: "human", id: access.actor.userId, identityRef: access.session },
        access: { resource: "workspace", action: "read", ownership: "tenant" }, scope: { kind: "tenant" } });
      return true;
    } catch (error) {
      if (error instanceof HttpException && [401, 403, 409].includes(error.getStatus())) return false;
      throw error;
    }
  }

  async run<T>(scope: Scope, capability: "exportAllowed" | "privacyAllowed", rate: "read" | "write",
    action: (tx: Sql, access: Access) => Promise<T>) {
    if (!this.policy[capability](scope.tenantId)) throw new ForbiddenException();
    const key = "merchant-data:" + rate + ":" + scope.tenantId + ":" + scope.principal.id;
    if (!await this.identity.limit(key, rate === "read" ? 120 : 18, 60)) throw limited();
    try {
      return await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout='3000ms'");
        await tx.query("SET LOCAL lock_timeout='1500ms'");
        const access = await this.owner(tx, scope);
        if (!this.policy[capability](access.tenant)) throw new ForbiddenException();
        return action(tx, access);
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && ["55P03", "57014", "40P01", "40001", "ECONNREFUSED"].includes(String(error.code))) {
        throw new ServiceUnavailableException();
      }
      throw error;
    }
  }

  async branch(tx: Sql, tenant: string, branch: string | null) {
    if (!branch) return true;
    const { rows } = await tx.query("SELECT 1 FROM branches WHERE tenant_id=$1 AND id=$2 AND status='ACTIVE' FOR SHARE", [tenant, branch]);
    return rows.length === 1;
  }

  // Cursors carry PostgreSQL precision so rows created within a millisecond cannot skip a page.
  async page<T extends { id: string; cursor_time: string }>(tx: Sql, access: Access, table: "report_jobs" | "privacy_requests",
    columns: string, limit: number, cursor?: string) {
    const sign = (value: string) => {
      const purpose = "merchant-data-cursor";
      return mac(this.policy.proofKey, purpose, table, access.tenant, access.actor.memberId, access.session, access.revision, value);
    };
    let time: string | null = null, position: string | null = null;
    if (cursor) {
      const [body, proof] = cursor.split(".");
      if (!body || !proof || !equal(sign(body), Buffer.from(proof, "base64url"))) invalid("cursor");
      const [parsedTime, parsedPosition] = JSON.parse(Buffer.from(body, "base64url").toString()) as [string, string];
      if (!Number.isFinite(Date.parse(parsedTime)) || !uuid.test(parsedPosition)) invalid("cursor");
      time = parsedTime;
      position = parsedPosition;
    }
    const { rows } = await tx.query<T>("SELECT " + columns + ",created_at::text AS cursor_time FROM " + table
      + " WHERE tenant_id=$1 AND requester_membership_id=$2 AND ($3::timestamptz IS NULL OR (created_at,id)<($3,$4::uuid))"
      + " ORDER BY created_at DESC,id DESC LIMIT $5", [access.tenant, access.actor.memberId, time, position, limit + 1]);
    const last = rows.length > limit ? rows[limit - 1] : undefined;
    const anchor = last ? Buffer.from(JSON.stringify([last.cursor_time, last.id])).toString("base64url") : undefined;
    return { rows: rows.slice(0, limit), nextCursor: anchor ? anchor + "." + sign(anchor).toString("base64url") : null };
  }
}
