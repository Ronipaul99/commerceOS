import { ConflictException, ForbiddenException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { delta } from "../audit-history/capture.js";
import type { AuditCapture } from "../audit-history/capture.js";
import { requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import type { FixtureExportProjection } from "../import-commit/export-projection.js";
import type { PreviewClaim } from "../imports/service.js";
import { csvLine } from "../imports/validation.js";
import { apiTelemetry } from "../observability.js";
import { equal, mac, seal, unseal, uuid } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import { limited, ownerActor, unavailable } from "./model.js";
import type { Access, Dataset, ExportError, ExportInput, Format, JobStatus, MerchantAuthority, Scope } from "./model.js";

type Job = { tenant_id: string; id: string; requester_membership_id: string; requester_user_id: string; requester_session_id: string;
  workspace_revision: string; dataset: Dataset; format: Format; branch_id: string | null; fingerprint: string;
  request_id: string; schema_version: number; status: JobStatus; version: number; generation: number; attempts: number;
  created_at: Date; updated_at: Date; snapshot_at: Date | null; expires_at: Date | null; row_count: number | null;
  error_code: ExportError | null; now: Date; cursor_time: string };
type Grant = { generation: number; nonce: string; expires_at: Date; consumed_at: Date | null; workspace_revision: string; key_digest: string };

const jobColumns = "tenant_id,id,requester_membership_id,requester_user_id,requester_session_id,workspace_revision,"
  + "dataset,format,branch_id,fingerprint,request_id,schema_version,status,version,generation,attempts,"
  + "created_at,updated_at,snapshot_at,expires_at,row_count,error_code,clock_timestamp() AS now";
const maxRows = 1000;
const maxBytes = 512 * 1024;
const columns = {
  CATALOG: ["id", "sku", "kind", "parentId", "name", "unit", "importReceiptId", "importRow"],
  CUSTOMERS: ["id", "displayName", "importReceiptId", "importRow"],
  OPENING_STOCK: ["id", "branchId", "locationId", "skuId", "kind", "quantity", "unit", "effectiveAt", "reversesId", "importReceiptId", "importRow"],
} as const;
type ExportRow = Record<string, string | number | null>;
const snapshotHeaders = ["schemaVersion", "snapshotAt"];
const artifactPurpose = (job: Job) => ["merchant-export", job.tenant_id, job.id, job.format, job.schema_version].join(":");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const isReady = (job: Job) => job.status === "READY" && !!job.expires_at && +job.expires_at > +job.now;
const active = (status: JobStatus) => status === "QUEUED" || status === "RUNNING";
function view(job: Job) {
  return { id: job.id, dataset: job.dataset, format: job.format, branchId: job.branch_id, schemaVersion: job.schema_version,
    status: job.status === "READY" && !isReady(job) ? "EXPIRED" as const : job.status, version: job.version,
    createdAt: job.created_at.toISOString(), updatedAt: job.updated_at.toISOString(), snapshotAt: job.snapshot_at?.toISOString() ?? null,
    expiresAt: job.expires_at?.toISOString() ?? null, rowCount: job.row_count, errorCode: job.error_code };
}

function requester(job: Job): Access {
  return { tenant: job.tenant_id, actor: ownerActor(job.requester_membership_id, job.requester_user_id),
    session: job.requester_session_id, revision: job.workspace_revision };
}

export class MerchantReports {
  constructor(private readonly identity: OwnerIdentity, private readonly authority: MerchantAuthority,
    private readonly source: FixtureExportProjection, private readonly audit: AuditCapture) {}

  private allowed(tenant: string, dataset: Dataset) {
    const policy = this.authority.policy;
    return policy.exportAllowed(tenant) && (dataset !== "CUSTOMERS" || policy.customerNames(tenant));
  }

  private async job(tx: Sql, access: Access, id: string, lock = false) {
    const { rows: [job] } = await tx.query<Job>("SELECT " + jobColumns + " FROM report_jobs"
      + " WHERE tenant_id=$1 AND requester_membership_id=$2 AND id=$3" + (lock ? " FOR UPDATE" : ""),
    [access.tenant, access.actor.memberId, id]);
    if (!job) throw unavailable();
    return job;
  }

  list(scope: Scope, limit: number, cursor?: string) {
    return this.authority.run(scope, "exportAllowed", "read", async (tx, a) => {
      const page = await this.authority.page<Job>(tx, a, "report_jobs", jobColumns, limit, cursor);
      return { items: page.rows.map(view), nextCursor: page.nextCursor };
    });
  }

  detail(scope: Scope, id: string) {
    return this.authority.run(scope, "exportAllowed", "read", async (tx, a) => view(await this.job(tx, a, id)));
  }

  create(scope: Scope, input: ExportInput, key: string, requestId: string) {
    return this.authority.run(scope, "exportAllowed", "write", async (tx, a) => {
      if (!this.allowed(a.tenant, input.dataset)) throw new ForbiddenException();
      if (!await this.authority.branch(tx, a.tenant, input.branchId)) throw unavailable();
      if (input.branchId && !await this.audit.rememberBranch(tx, a.tenant, input.branchId)) throw unavailable();
      const digest = hash(input);
      const { rows: [previous] } = await tx.query<Job>("SELECT " + jobColumns + " FROM report_jobs"
        + " WHERE tenant_id=$1 AND requester_membership_id=$2 AND requester_session_id=$3 AND idempotency_key=$4",
      [a.tenant, a.actor.memberId, a.session, key]);
      if (previous) { requireMatchingFingerprint(previous.fingerprint, digest); return view(previous); }
      const { rows: [row] } = await tx.query<Job>("INSERT INTO report_jobs(tenant_id,id,requester_membership_id,requester_user_id,"
        + "requester_session_id,workspace_revision,dataset,format,branch_id,idempotency_key,fingerprint,request_id)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING RETURNING " + jobColumns,
      [a.tenant, randomUUID(), a.actor.memberId, a.actor.userId, a.session, a.revision, input.dataset, input.format, input.branchId,
        key, digest, uuid.test(requestId) ? requestId : randomUUID()]);
      if (!row) throw limited();
      await this.status(tx, row, null, a.actor, requestId);
      return view(row);
    });
  }

  cancel(scope: Scope, id: string, match: unknown, requestId: string) {
    return this.authority.run(scope, "exportAllowed", "write", async (tx, a) => {
      const prev = await this.job(tx, a, id, true);
      requireCurrentVersion(match, prev.version);
      if (!active(prev.status)) throw new ConflictException({ code: "EXPORT_NOT_CANCELLABLE", message: "The export already finished." });
      const { rows: [row] } = await tx.query<Job>("UPDATE report_jobs SET status='CANCELLED',finished_at=clock_timestamp(),"
        + "lease_until=NULL,version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2 RETURNING " + jobColumns,
      [a.tenant, id]);
      await this.status(tx, row!, prev.status, a.actor, requestId);
      return view(row!);
    });
  }

  private async checkDownload(tx: Sql, a: Access, row: Job) {
    if (!isReady(row) || a.session !== row.requester_session_id || a.revision !== row.workspace_revision
        || !this.allowed(a.tenant, row.dataset) || !await this.authority.branch(tx, a.tenant, row.branch_id)) throw unavailable();
  }

  private grantProof(job: Job, grant: Grant) {
    const purpose = "merchant-export-download";
    return mac(this.authority.policy.proofKey, purpose, job.tenant_id, job.id, job.requester_membership_id, job.requester_user_id,
      job.requester_session_id, grant.workspace_revision, grant.nonce, String(grant.generation), grant.expires_at.toISOString());
  }

  private async latestGrant(tx: Sql, job: Job) {
    const { rows: [grant] } = await tx.query<Grant>("SELECT generation,nonce,workspace_revision,expires_at,consumed_at,key_digest"
      + " FROM report_download_grants WHERE tenant_id=$1 AND job_id=$2 ORDER BY generation DESC LIMIT 1", [job.tenant_id, job.id]);
    return grant;
  }

  issueGrant(scope: Scope, id: string, match: unknown, key: string, requestId: string) {
    return this.authority.run(scope, "exportAllowed", "write", async (tx, a) => {
      const row = await this.job(tx, a, id, true);
      await this.checkDownload(tx, a, row);
      requireCurrentVersion(match, row.version);
      const purpose = "merchant-export-issue";
      const digest = mac(this.authority.policy.proofKey, purpose, a.tenant, row.id, key).toString("hex");
      const current = await this.latestGrant(tx, row);
      if (current?.key_digest === digest) {
        if (current.consumed_at || +current.expires_at <= +row.now) throw unavailable();
        return { proof: this.grantProof(row, current).toString("base64url"), expiresAt: current.expires_at.toISOString() };
      }
      const generation = (current?.generation ?? 0) + 1;
      if (generation > 5) throw limited();
      const { rows: [grant] } = await tx.query<Grant>("WITH timing AS (SELECT clock_timestamp() AS now)"
        + " INSERT INTO report_download_grants(tenant_id,job_id,generation,nonce,key_digest,workspace_revision,issued_at,expires_at)"
        + " SELECT $1,$2,$3,$4,$5,$6,now,LEAST($7::timestamptz,date_trunc('milliseconds',now+interval '60 seconds'))"
        + " FROM timing WHERE now<$7 ON CONFLICT DO NOTHING RETURNING *",
      [a.tenant, row.id, generation, randomUUID(), digest, a.revision, row.expires_at]);
      if (!grant) throw unavailable();
      await this.grantAudit(tx, row, grant, a, requestId, false);
      return { proof: this.grantProof(row, grant).toString("base64url"), expiresAt: grant.expires_at.toISOString() };
    });
  }

  download(scope: Scope, id: string, proof: string, requestId: string) {
    return this.authority.run(scope, "exportAllowed", "write", async (tx, a) => {
      const row = await this.job(tx, a, id, true);
      await this.checkDownload(tx, a, row);
      const grant = await this.latestGrant(tx, row);
      if (!grant || grant.consumed_at || !equal(Buffer.from(proof, "base64url"), this.grantProof(row, grant))) throw unavailable();
      const { rows: [artifact] } = await tx.query<{ payload: Buffer; byte_count: number }>("SELECT payload,byte_count FROM report_jobs"
        + " WHERE tenant_id=$1 AND id=$2 AND expires_at>clock_timestamp() AND key_version=1", [a.tenant, id]);
      if (!artifact) throw unavailable();
      const bytes = Buffer.from(unseal<string>(this.authority.policy.artifactKey, artifactPurpose(row), artifact.payload), "base64");
      if (bytes.length !== artifact.byte_count) throw unavailable();
      const used = await tx.query("WITH timing AS (SELECT clock_timestamp() AS now) UPDATE report_download_grants SET consumed_at=now"
        + " FROM timing WHERE tenant_id=$1 AND job_id=$2 AND generation=$3 AND consumed_at IS NULL AND expires_at>now RETURNING nonce",
      [a.tenant, id, grant.generation]);
      if (!used.rows.length) throw unavailable();
      await this.grantAudit(tx, row, grant, a, requestId, true);
      return { bytes, format: row.format, schemaVersion: row.schema_version, snapshotAt: row.snapshot_at!.toISOString() };
    });
  }

  private grantAudit(tx: Sql, row: Job, grant: Grant, a: Access, requestId: string, redeemed: boolean) {
    return this.audit.append(tx, { tenantId: a.tenant, branchId: row.branch_id, resourceId: row.id, sourceId: grant.nonce,
      actor: a.actor, action: redeemed ? "REPORT_DOWNLOAD_REDEEMED" : "REPORT_DOWNLOAD_ISSUED", sourceVersion: redeemed ? 2 : 1,
      requestId, reason: "EXPORT_DOWNLOAD", changes: [] });
  }

  private status(tx: Sql, row: Job, previous: JobStatus | null, actor: Access["actor"] | { kind: "SYSTEM" } = { kind: "SYSTEM" },
    requestId = row.request_id) {
    return this.audit.append(tx, { tenantId: row.tenant_id, branchId: row.branch_id, resourceId: row.id, actor,
      action: "REPORT_JOB_CHANGED", sourceVersion: row.version, requestId, reason: "EXPORT_STATUS",
      changes: delta("status", previous, row.status) });
  }

  private async workBudget(tx: Sql) {
    await tx.query("SET LOCAL statement_timeout='3000ms'");
    await tx.query("SET LOCAL lock_timeout='1500ms'");
  }

  claim(limit: number) {
    return this.identity.db.transaction(async tx => {
      await this.workBudget(tx);
      const { rows } = await tx.query<Job>("SELECT " + jobColumns + " FROM report_jobs WHERE attempts<3"
        + " AND ((status='QUEUED' AND due_at<=clock_timestamp()) OR (status='RUNNING' AND lease_until<=clock_timestamp()))"
        + " ORDER BY due_at,tenant_id,id LIMIT $1 FOR UPDATE SKIP LOCKED", [Math.min(limit, 2)]);
      const claims: PreviewClaim[] = [];
      for (const prior of rows) {
        const { rows: [row] } = await tx.query<Job>("UPDATE report_jobs SET status='RUNNING',generation=generation+1,"
          + " attempts=attempts+1,started_at=COALESCE(started_at,clock_timestamp()),lease_until=clock_timestamp()+interval '15 seconds',"
          + " version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2 RETURNING " + jobColumns, [prior.tenant_id, prior.id]);
        await this.status(tx, row!, prior.status);
        claims.push({ tenant: row!.tenant_id, job: row!.id, generation: row!.generation });
      }
      return claims;
    });
  }

  private async currentClaim(tx: Sql, claim: PreviewClaim) {
    const { rows: [row] } = await tx.query<Job>("SELECT " + jobColumns + " FROM report_jobs WHERE tenant_id=$1 AND id=$2"
      + " AND generation=$3 AND status='RUNNING' AND lease_until>clock_timestamp() FOR UPDATE", [claim.tenant, claim.job, claim.generation]);
    return row;
  }

  async process(claim: PreviewClaim) {
    const observation = apiTelemetry.begin("merchant-export.process");
    try {
      await observation.run(() => this.generate(claim));
      observation.end("ok");
    } catch {
      observation.end("error");
      await this.finish(claim);
    }
  }

  private async authorized(tx: Sql, row: Job) {
    return this.allowed(row.tenant_id, row.dataset) && await this.authority.worker(tx, requester(row))
      && await this.authority.branch(tx, row.tenant_id, row.branch_id);
  }

  private async generate(claim: PreviewClaim) {
    const { rows: [job] } = await this.identity.db.query<Job>("SELECT " + jobColumns + " FROM report_jobs"
      + " WHERE tenant_id=$1 AND id=$2 AND generation=$3 AND status='RUNNING'", [claim.tenant, claim.job, claim.generation]);
    if (!job) return;
    const snapshot = await this.identity.db.transaction(async tx => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await this.workBudget(tx);
      if (!await this.authorized(tx, job) || !await this.currentClaim(tx, claim)) return;
      const { rows: [clock] } = await tx.query<{ captured: Date }>("SELECT transaction_timestamp() AS captured");
      const data = job.dataset === "OPENING_STOCK" ? await this.source.stock(tx, job.tenant_id, job.branch_id!, maxRows + 1)
        : await this.source.entities(tx, job.tenant_id, job.dataset, maxRows + 1);
      return { at: clock!.captured, data };
    });
    if (!snapshot) return this.finish(claim, "EXPORT_ACCESS_CHANGED");
    if (snapshot.data.length > maxRows) return this.finish(claim, "EXPORT_LIMIT_EXCEEDED");
    const snapshotAt = snapshot.at.toISOString(), rows: ExportRow[] = snapshot.data as ExportRow[];
    const selected = columns[job.dataset];
    const serialized = job.format === "JSON" ? JSON.stringify({ schemaVersion: job.schema_version, dataset: job.dataset, snapshotAt, rows })
      : csvLine([...snapshotHeaders, ...selected]) + rows.map(row => csvLine([job.schema_version, snapshotAt, ...selected.map(name => row[name] ?? "")])).join("");
    const bytes = Buffer.from(serialized);
    if (bytes.length > maxBytes) return this.finish(claim, "EXPORT_LIMIT_EXCEEDED");
    const payload = seal(this.authority.policy.artifactKey, artifactPurpose(job), bytes.toString("base64"));
    await this.identity.db.transaction(async tx => {
      await this.workBudget(tx);
      const allowed = await this.authorized(tx, job);
      const current = await this.currentClaim(tx, claim);
      if (!current) return;
      if (!allowed) return this.fail(tx, current, "EXPORT_ACCESS_CHANGED");
      const { rows: [ready] } = await tx.query<Job>("UPDATE report_jobs SET status='READY',version=version+1,lease_until=NULL,"
        + " finished_at=clock_timestamp(),updated_at=clock_timestamp(),snapshot_at=$3,expires_at=clock_timestamp()+interval '5 minutes',"
        + " row_count=$4,byte_count=$5,payload=$6,key_version=1 WHERE tenant_id=$1 AND id=$2 RETURNING " + jobColumns,
      [job.tenant_id, job.id, snapshot.at, rows.length, bytes.length, payload]);
      await this.status(tx, ready!, current.status);
    });
  }

  private finish(claim: PreviewClaim, error?: ExportError) {
    return this.identity.db.transaction(async tx => {
      await this.workBudget(tx);
      const row = await this.currentClaim(tx, claim);
      if (!row) return;
      if (error || row.attempts >= 3) return this.fail(tx, row, error ?? "EXPORT_UNAVAILABLE");
      const { rows: [queued] } = await tx.query<Job>("UPDATE report_jobs SET status='QUEUED',lease_until=NULL,"
        + " due_at=clock_timestamp()+($3 * interval '500 milliseconds'),updated_at=clock_timestamp(),version=version+1"
        + " WHERE tenant_id=$1 AND id=$2 RETURNING " + jobColumns, [row.tenant_id, row.id, 2 ** (row.attempts - 1)]);
      await this.status(tx, queued!, row.status);
    });
  }

  private async fail(tx: Sql, row: Job, code: ExportError) {
    const { rows: [failed] } = await tx.query<Job>("UPDATE report_jobs SET status='FAILED',error_code=$3,lease_until=NULL,"
      + " finished_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING " + jobColumns,
    [row.tenant_id, row.id, code]);
    await this.status(tx, failed!, row.status);
  }

  expire() {
    return this.identity.db.transaction(async tx => {
      await this.workBudget(tx);
      const { rows } = await tx.query<Job>("SELECT " + jobColumns + " FROM report_jobs WHERE"
        + " (status='READY' AND expires_at<=clock_timestamp()) OR (status='RUNNING' AND attempts>=3 AND lease_until<=clock_timestamp())"
        + " ORDER BY COALESCE(expires_at,lease_until),id LIMIT 16 FOR UPDATE SKIP LOCKED");
      for (const row of rows) {
        if (row.status === "RUNNING") { await this.fail(tx, row, "EXPORT_UNAVAILABLE"); continue; }
        const { rows: [expired] } = await tx.query<Job>("UPDATE report_jobs SET status='EXPIRED',payload=NULL,key_version=NULL,"
          + " version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2 RETURNING " + jobColumns, [row.tenant_id, row.id]);
        await tx.query("DELETE FROM report_download_grants WHERE tenant_id=$1 AND job_id=$2", [row.tenant_id, row.id]);
        await this.status(tx, expired!, row.status);
      }
    });
  }
}
