import { ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import { invalid, requireMatchingFingerprint } from "../http/contract.js";
import { csvLine } from "../imports/validation.js";
import { apiTelemetry } from "../observability.js";
import { equal, mac, seal, unseal, uuid } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { AuditCapture, categories, isAction, rules, safeChanges } from "./capture.js";
import type { Action, Category, MemberActor } from "./capture.js";

export type Filters = { from: string; to: string; category: Category | null; action: Action | null; branchId: string | null };
type Scope = RequestContext["auth"];
type Access = { tenantId: string; revision: string; sessionId: string; actor: MemberActor };
type AuditRow = { id: string; branch_id: string | null; occurred_at: Date; cursor_time: string; category: Category; action: Action;
  resource_kind: string; resource_id: string; related_kind: string | null; related_id: string | null;
  actor_kind: "MEMBER" | "SYSTEM" | "SUPPORT"; actor_member_id: string | null; operator_ref: string | null;
  reason_code: string; request_id: string; changes: unknown };
type ExportRow = { id: string; expires_at: Date; row_count: number; filter_digest: string; workspace_revision: string; payload: Buffer | null; branch_id: string | null };
type SupportGrant = { tenantId: string; branchId: string; expiresAt: Date; categories: readonly Category[] };
export type AuditFixturePolicy = {
  capture: (tenantId: string) => boolean;
  read: (tenantId: string) => boolean;
  export: (tenantId: string) => boolean;
  support?: (tx: Sql, operatorId: string, caseId: string) => Promise<SupportGrant | undefined>;
};

const summaryColumns = "id,branch_id,occurred_at,occurred_at::text AS cursor_time,category,action,resource_kind,resource_id,"
  + "related_kind,related_id,actor_kind,actor_member_id,operator_ref,reason_code,request_id";
const unavailable = () => new NotFoundException();
const timeoutCodes = ["55P03", "57014", "40P01"];
const artifactPurpose = (tenant: string, id: string) => "audit-export:" + tenant + ":" + id;
const exportLimit = 500;
const exportBytes = 128 * 1024;

function summary(row: AuditRow) {
  if (!isAction(row.action) || rules[row.action][0] !== row.category || rules[row.action][2] !== row.resource_kind) {
    throw new ServiceUnavailableException();
  }
  return {
    id: row.id, occurredAt: row.occurred_at.toISOString(), category: row.category, action: row.action, branchId: row.branch_id,
    resource: { kind: row.resource_kind, id: row.resource_id },
    relatedDocument: row.related_kind && row.related_id ? { kind: row.related_kind, id: row.related_id } : null,
    actor: { kind: row.actor_kind, reference: row.actor_member_id ?? row.operator_ref }, reasonCode: row.reason_code, requestId: row.request_id,
  };
}

export class AuditHistoryService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly policy: AuditFixturePolicy, private readonly capture: AuditCapture) {}

  private async run<T>(scope: Scope, operation: "audit-history.read" | "audit-history.export", work: (tx: Sql, access: Access) => Promise<T>) {
    if (!this.policy.read(scope.tenantId)) throw new ForbiddenException();
    if (!await this.identity.limit(operation + ":" + scope.tenantId + ":" + scope.principal.id, operation === "audit-history.read" ? 120 : 12, 60)) {
      throw new HttpException("Audit request limit reached", 429);
    }
    const observation = apiTelemetry.begin(operation);
    try {
      const result = await observation.run(() => this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL lock_timeout='1500ms'");
        await tx.query("SET LOCAL statement_timeout='3500ms'");
        const owner = await this.workspaces.lockOnboarding(tx, scope);
        if (!owner.elevated || !this.policy.read(owner.tenantId) || scope.principal.kind !== "human") throw new ForbiddenException();
        return work(tx, { tenantId: owner.tenantId, revision: scope.revision, sessionId: scope.principal.identityRef,
          actor: { kind: "MEMBER", memberId: owner.membershipId, userId: owner.userId } });
      }));
      observation.end("ok");
      return result;
    } catch (error) {
      observation.end(error instanceof HttpException && error.getStatus() < 500 ? "denied" : "error");
      if (error instanceof Error && "code" in error && timeoutCodes.includes(String(error.code))) throw new ServiceUnavailableException();
      throw error;
    }
  }

  private async branch(tx: Sql, tenant: string, id: string | null) {
    if (!id) return;
    const { rows } = await tx.query("SELECT 1 FROM branches WHERE tenant_id=$1 AND id=$2 UNION ALL"
      + " SELECT 1 FROM audit_branch_refs WHERE tenant_id=$1 AND branch_id=$2 LIMIT 1", [tenant, id]);
    if (!rows.length) throw unavailable();
  }

  private signature(access: Access, filters: Filters, cursor: string) {
    const purpose = "audit-history-cursor";
    return mac(this.identity.keys.lookup, purpose, access.tenantId, access.actor.memberId, access.sessionId, access.revision,
      JSON.stringify(filters), cursor);
  }

  list(scope: Scope, filters: Filters, limit: number, cursor?: string) {
    return this.run(scope, "audit-history.read", async (tx, access) => {
      await this.branch(tx, access.tenantId, filters.branchId);
      let anchor: { time: string; id: string; watermark: string } | undefined;
      if (cursor) {
        const [body, tag] = cursor.split(".");
        if (!body || !tag || !equal(Buffer.from(tag, "base64url"), this.signature(access, filters, body))) invalid("cursor");
        const parsed = JSON.parse(Buffer.from(body, "base64url").toString()) as { time: string; id: string; watermark: string };
        if (!parsed || !uuid.test(parsed.id) || !Number.isFinite(Date.parse(parsed.time)) || !Number.isFinite(Date.parse(parsed.watermark))) invalid("cursor");
        anchor = parsed;
      }
      const { rows: [clock] } = await tx.query<{ now: string }>("SELECT clock_timestamp()::text AS now");
      const watermark = anchor?.watermark ?? clock!.now;
      const rows = await this.rows(tx, access.tenantId, filters, limit + 1, false, watermark, anchor);
      const items = rows.slice(0, limit).map(summary);
      const last = rows[limit - 1];
      const encoded = rows.length > limit && last
        ? Buffer.from(JSON.stringify({ time: last.cursor_time, id: last.id, watermark })).toString("base64url") : null;
      return { items, canExport: this.policy.export(access.tenantId) && this.policy.capture(access.tenantId),
        nextCursor: encoded ? encoded + "." + this.signature(access, filters, encoded).toString("base64url") : null };
    });
  }

  detail(scope: Scope, id: string) {
    return this.run(scope, "audit-history.read", async (tx, access) => {
      const { rows: [row] } = await tx.query<AuditRow>("SELECT " + summaryColumns + ",changes FROM audit_logs WHERE tenant_id=$1 AND id=$2",
        [access.tenantId, id]);
      if (!row) throw unavailable();
      return { ...summary(row), changes: safeChanges(row.action, row.changes) };
    });
  }

  private async rows(tx: Sql, tenant: string, filters: Filters, limit: number, includeChanges: boolean, watermark: string | null,
    anchor?: { time: string; id: string }, permittedCategories?: readonly Category[]) {
    const { rows } = await tx.query<AuditRow>("SELECT " + summaryColumns + (includeChanges ? ",changes" : "") + " FROM audit_logs"
      + " WHERE tenant_id=$1 AND occurred_at>=$2::timestamptz AND occurred_at<$3::timestamptz"
      + " AND ($4::varchar IS NULL OR category=$4) AND ($5::varchar IS NULL OR action=$5) AND ($6::uuid IS NULL OR branch_id=$6)"
      + " AND ($7::timestamptz IS NULL OR occurred_at<=$7) AND ($8::timestamptz IS NULL OR (occurred_at,id)<($8,$9::uuid))"
      + " AND ($10::varchar[] IS NULL OR category=ANY($10)) ORDER BY occurred_at DESC,id DESC LIMIT $11",
    [tenant, filters.from, filters.to, filters.category, filters.action, filters.branchId, watermark, anchor?.time ?? null, anchor?.id ?? null,
      permittedCategories ?? null, limit]);
    return rows;
  }

  private grant(access: Access, row: ExportRow) {
    const purpose = "audit-export-download";
    return mac(this.identity.keys.lookup, purpose, access.tenantId, access.actor.memberId, access.actor.userId,
      access.sessionId, row.workspace_revision, row.id, row.filter_digest, row.branch_id ?? "", row.expires_at.toISOString());
  }

  private exportView(access: Access, row: ExportRow) {
    if (!row.payload || +row.expires_at <= +this.identity.now() || row.workspace_revision !== access.revision) throw unavailable();
    return { exportId: row.id, format: "CSV" as const, rowCount: row.row_count, expiresAt: row.expires_at.toISOString(),
      downloadUrl: "/api/v1/audit-logs/exports/" + row.id + "/download?grant=" + this.grant(access, row).toString("base64url") };
  }

  createExport(scope: Scope, filters: Filters, key: string, requestId: string) {
    return this.run(scope, "audit-history.export", async (tx, access) => {
      if (!this.policy.export(access.tenantId) || !this.policy.capture(access.tenantId)) throw new ForbiddenException();
      await this.branch(tx, access.tenantId, filters.branchId);
      await tx.query("WITH expired AS (SELECT id FROM audit_exports WHERE tenant_id=$1 AND expires_at<=clock_timestamp()"
        + " AND payload IS NOT NULL ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED)"
        + " UPDATE audit_exports SET payload=NULL FROM expired WHERE tenant_id=$1 AND audit_exports.id=expired.id", [access.tenantId]);
      const filterPurpose = "audit-filter";
      const digest = mac(this.identity.keys.lookup, filterPurpose, access.tenantId, JSON.stringify(filters)).toString("hex");
      const { rows: [prior] } = await tx.query<ExportRow>("SELECT * FROM audit_exports WHERE tenant_id=$1 AND member_id=$2 AND session_id=$3"
        + " AND idempotency_key=$4 FOR UPDATE", [access.tenantId, access.actor.memberId, access.sessionId, key]);
      if (prior) {
        requireMatchingFingerprint(prior.filter_digest, digest);
        return this.exportView(access, prior);
      }
      const rows = await this.rows(tx, access.tenantId, filters, exportLimit + 1, true, null);
      const tooLarge = () => new HttpException({ code: "AUDIT_EXPORT_TOO_LARGE", message: "Choose a smaller range or narrower audit filters." }, 422);
      if (rows.length > exportLimit) throw tooLarge();
      const header = ["Time UTC", "Category", "Action", "Branch", "Resource type", "Resource", "Related type", "Related document",
        "Actor type", "Actor reference", "Reason", "Request reference", "Changes"];
      const csv = csvLine(header) + rows.map(row => {
        const event = summary(row);
        return csvLine([event.occurredAt, event.category, event.action, event.branchId ?? "", event.resource.kind, event.resource.id,
          event.relatedDocument?.kind ?? "", event.relatedDocument?.id ?? "", event.actor.kind, event.actor.reference ?? "",
          event.reasonCode, event.requestId, JSON.stringify(safeChanges(event.action, row.changes))]);
      }).join("");
      const bytes = Buffer.from(csv);
      if (bytes.length > exportBytes) throw tooLarge();
      const id = randomUUID(), payload = seal(this.identity.keys.sealing, artifactPurpose(access.tenantId, id), bytes.toString("base64"));
      if (filters.branchId && !await this.capture.rememberBranch(tx, access.tenantId, filters.branchId)) throw unavailable();
      const { rows: [created] } = await tx.query<ExportRow>("INSERT INTO audit_exports(tenant_id,id,member_id,user_id,session_id,workspace_revision,"
        + " idempotency_key,filter_digest,branch_id,row_count,payload,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,"
        + " date_trunc('milliseconds',clock_timestamp()+interval '60 seconds')) RETURNING *", [access.tenantId, id, access.actor.memberId,
        access.actor.userId, access.sessionId, access.revision, key, digest, filters.branchId, rows.length, payload]);
      await this.exportAudit(tx, access, created!, requestId, "AUDIT_EXPORT_CREATED", 1);
      return this.exportView(access, created!);
    });
  }

  download(scope: Scope, id: string, proof: string, requestId: string) {
    return this.run(scope, "audit-history.export", async (tx, access) => {
      if (!this.policy.export(access.tenantId) || !this.policy.capture(access.tenantId)) throw unavailable();
      const { rows: [row] } = await tx.query<ExportRow>("SELECT * FROM audit_exports WHERE tenant_id=$1 AND id=$2 AND member_id=$3"
        + " AND user_id=$4 AND session_id=$5 AND redeemed_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE",
      [access.tenantId, id, access.actor.memberId, access.actor.userId, access.sessionId]);
      if (!row?.payload || row.workspace_revision !== access.revision || !equal(Buffer.from(proof, "base64url"), this.grant(access, row))) throw unavailable();
      await this.branch(tx, access.tenantId, row.branch_id);
      const bytes = Buffer.from(unseal<string>(this.identity.keys.sealing, artifactPurpose(access.tenantId, id), row.payload), "base64");
      const result = await tx.query("UPDATE audit_exports SET redeemed_at=clock_timestamp(),payload=NULL"
        + " WHERE tenant_id=$1 AND id=$2 AND expires_at>clock_timestamp() RETURNING id", [access.tenantId, id]);
      if (!result.rows.length) throw unavailable();
      await this.exportAudit(tx, access, row, requestId, "AUDIT_EXPORT_REDEEMED", 2);
      return bytes;
    });
  }

  private exportAudit(tx: Sql, access: Access, row: ExportRow, requestId: string,
    action: "AUDIT_EXPORT_CREATED" | "AUDIT_EXPORT_REDEEMED", sourceVersion: number) {
    return this.capture.append(tx, { tenantId: access.tenantId, branchId: row.branch_id, actor: access.actor, action,
      resourceId: row.id, sourceVersion, requestId, reason: "SCOPED_EXPORT", changes: [] });
  }

  // The separately verified platform composition owns this port. The browser service never accepts a support identity.
  async listForSupport(operatorId: string, caseId: string, filter: Filters, requestId: string) {
    if (this.identity.stageGoogleOnly || !uuid.test(operatorId) || !uuid.test(caseId)) throw unavailable();
    return this.identity.db.transaction(async tx => {
      const grant = await this.policy.support?.(tx, operatorId, caseId);
      if (!grant || !grant.categories.length || grant.categories.some(value => !categories.includes(value))
          || +grant.expiresAt <= +this.identity.now() || !this.policy.read(grant.tenantId) || !this.policy.capture(grant.tenantId)
          || (filter.branchId && filter.branchId !== grant.branchId)) throw unavailable();
      await this.branch(tx, grant.tenantId, grant.branchId);
      const rows = await this.rows(tx, grant.tenantId, { ...filter, branchId: grant.branchId }, 100, false, null, undefined, grant.categories);
      if (+grant.expiresAt <= +this.identity.now()) throw unavailable();
      await this.capture.append(tx, { tenantId: grant.tenantId, branchId: grant.branchId, action: "SUPPORT_HISTORY_READ", resourceId: caseId,
        sourceId: uuid.test(requestId) ? requestId : randomUUID(), sourceVersion: 1, requestId, actor: { kind: "SUPPORT", operatorId, caseId },
        reason: "AUTHORIZED_CASE", changes: [] });
      return rows.map(row => {
        const view = summary(row);
        return { id: view.id, occurredAt: view.occurredAt, category: view.category, action: view.action, branchId: view.branchId, reasonCode: view.reasonCode };
      });
    });
  }
}
