import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import type { PrivateStorage } from "@businessos/file-jobs";
import type { BranchSettingsService } from "../branch-settings/service.js";
import { requireMatchingFingerprint } from "../http/contract.js";
import { apiTelemetry } from "../observability.js";
import { mac, equal } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import { withDeadline } from "../security/policy.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { fields, maxBytes, requireMapping } from "./input.js";
import type { Format, Intent, Kind, Mapping, RowStatus } from "./input.js";
import { inspectSheet, SheetError } from "./sheet.js";
import { csvLine, validateRows } from "./validation.js";
import type { ImportAuthority, PreviewRow } from "./validation.js";

type Scope = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type State = "AWAITING_UPLOAD" | "QUARANTINED" | "MAPPING_READY" | "QUEUED" | "RUNNING" | "READY" | "REJECTED" | "FAILED" | "CANCELLED" | "EXPIRED";
type Counts = { accepted: number; warnings: number; rejected: number };
type Job = {
  id: string; tenant_id: string; actor_membership_id: string; actor_user_id: string; branch_id: string | null;
  kind: Kind; format: Format; status: State; version: number; digest: string | null; size_bytes: number;
  columns: string[]; mapping_version: number | null; counts: Counts | null; error_code: string | null;
  generation: number; attempts: number; expires_at: Date; updated_at: Date;
};
type Command = { fingerprint: string; job_id: string };
export type PreviewClaim = { tenant: string; job: string; generation: number };
export type ImportFixturePolicy = {
  entitled: (tenantId: string) => boolean;
  commitEnabled?: (tenantId: string) => boolean;
  storage: PrivateStorage & { remove(key: string, signal: AbortSignal): Promise<void> };
  scan: (bytes: Uint8Array, format: Format, signal: AbortSignal) => Promise<"clean" | "rejected" | "unavailable">;
  readAuthority: (tx: Sql, scope: { tenantId: string; branchId: string | null }, kind: Kind) => Promise<ImportAuthority | undefined>;
};

const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const objectKey = (job: Job) => "imports/" + job.tenant_id + "/" + job.id;
const conflict = () => new ConflictException({ code: "VERSION_CONFLICT", message: "Import changed. Reload the current version." });

export class ImportService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly policy: ImportFixturePolicy, private readonly branches?: BranchSettingsService) {}

  private async scoped<T>(scope: Scope, work: (tx: Sql, owner: Owner) => Promise<T>) {
    if (!this.policy.entitled(scope.tenantId)) throw new ForbiddenException();
    if (!await this.identity.limit("imports:" + scope.tenantId + ":" + scope.principal.id, 120, 60)) {
      throw new HttpException("Too many requests", 429);
    }
    return this.identity.db.transaction(async tx => {
      const owner = await this.workspaces.lockOnboarding(tx, scope);
      if (!this.policy.entitled(owner.tenantId)) throw new ForbiddenException();
      return work(tx, owner);
    });
  }

  private async branch(tx: Sql, tenant: string, branch: string | null) {
    if (!branch) return true;
    const result = await this.branches?.onboardingReferences(tx, tenant, branch);
    return result?.branch?.status === "ACTIVE";
  }

  private async job(tx: Sql, owner: Owner, id: string) {
    const { rows: [job] } = await tx.query<Job>("SELECT * FROM import_jobs WHERE tenant_id=$1 AND id=$2 AND actor_membership_id=$3 FOR UPDATE",
      [owner.tenantId, id, owner.membershipId]);
    if (!job || !await this.branch(tx, owner.tenantId, job.branch_id)) throw new NotFoundException();
    if (job.expires_at <= this.identity.now() && job.status !== "EXPIRED") {
      return { ...job, status: "EXPIRED" as const, counts: null, error_code: null, columns: [], mapping_version: null };
    }
    return job;
  }

  private async view(tx: Sql, job: Job) {
    const snapshot = job.mapping_version ? await tx.query<{ mapping: Mapping }>(
      "SELECT mapping FROM import_mappings WHERE tenant_id=$1 AND job_id=$2 AND version=$3",
      [job.tenant_id, job.id, job.mapping_version]) : undefined;
    return { id: job.id, status: job.status, version: job.version, kind: job.kind, format: job.format,
      columns: job.columns.map((label, index) => ({ index, label })), mapping: snapshot?.rows[0]?.mapping ?? [],
      mappingVersion: job.mapping_version, counts: job.counts, errorCode: job.error_code,
      expiresAt: job.expires_at.toISOString(), updatedAt: job.updated_at.toISOString() };
  }

  private async replay(tx: Sql, owner: Owner, key: string, fingerprint: string) {
    const { rows: [past] } = await tx.query<Command>(
      "SELECT fingerprint,job_id FROM import_commands WHERE tenant_id=$1 AND actor_membership_id=$2 AND idempotency_key=$3",
      [owner.tenantId, owner.membershipId, key]);
    if (!past) return;
    requireMatchingFingerprint(past.fingerprint, fingerprint);
    return this.view(tx, await this.job(tx, owner, past.job_id));
  }

  private async record(tx: Sql, owner: Owner, key: string, fingerprint: string, job: Job) {
    await tx.query("INSERT INTO import_commands(tenant_id,actor_membership_id,idempotency_key,fingerprint,job_id) VALUES($1,$2,$3,$4,$5)",
      [owner.tenantId, owner.membershipId, key, fingerprint, job.id]);
    return this.view(tx, job);
  }

  template(scope: Scope, kind: Kind) {
    return this.scoped(scope, async () => csvLine([...fields[kind].required, ...fields[kind].optional]));
  }

  create(scope: Scope, input: Intent, key: string) {
    return this.scoped(scope, async (tx, owner) => {
      const fingerprint = hash(JSON.stringify(["create", input]));
      const replay = await this.replay(tx, owner, key, fingerprint);
      if (replay) return replay;
      if (!await this.branch(tx, owner.tenantId, input.branchReference)) throw new NotFoundException();
      const { rows: [quota] } = await tx.query<{ total: number; active: number }>(
        "SELECT count(*)::int AS total, count(*) FILTER (WHERE status IN ('AWAITING_UPLOAD','QUARANTINED','QUEUED','RUNNING'))::int AS active"
        + " FROM import_jobs WHERE tenant_id=$1 AND expires_at>clock_timestamp()", [owner.tenantId]);
      if (quota!.active >= 2 || quota!.total >= 12) throw new HttpException("Import quota reached", 429);
      const { rows: [job] } = await tx.query<Job>(
        "INSERT INTO import_jobs(tenant_id,id,actor_membership_id,actor_user_id,branch_id,kind,format,size_bytes,status,expires_at)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,'AWAITING_UPLOAD',clock_timestamp()+interval '1 hour') RETURNING *",
        [owner.tenantId, randomUUID(), owner.membershipId, owner.userId, input.branchReference, input.kind, input.format, input.sizeBytes]);
      return this.record(tx, owner, key, fingerprint, job!);
    });
  }

  get(scope: Scope, id: string) {
    return this.scoped(scope, async (tx, owner) => this.view(tx, await this.job(tx, owner, id)));
  }

  async upload(scope: Scope, id: string, version: number, read: (length: number) => Promise<Buffer>) {
    const admitted = await this.scoped(scope, (tx, owner) => this.job(tx, owner, id));
    if (admitted.status === "CANCELLED" || admitted.status === "EXPIRED") throw conflict();
    const bytes = await read(admitted.size_bytes);
    const digest = hash(bytes);
    const pin = await this.scoped(scope, async (tx, owner) => {
      const job = await this.job(tx, owner, id);
      if (job.status === "CANCELLED" || job.status === "EXPIRED" || job.digest && job.digest !== digest) throw conflict();
      if (job.status !== "AWAITING_UPLOAD") return this.view(tx, job);
      if (job.version !== version) throw conflict();
      await tx.query("UPDATE import_jobs SET digest=$3 WHERE tenant_id=$1 AND id=$2", [job.tenant_id, id, digest]);
    });
    if (pin) return pin;
    try {
      await withDeadline(2000, signal => this.policy.storage.putIfAbsent(objectKey(admitted), bytes, signal));
    } catch { throw new ServiceUnavailableException(); }
    return this.scoped(scope, async (tx, owner) => {
      const job = await this.job(tx, owner, id);
      if (job.status === "CANCELLED" || job.status === "EXPIRED" || job.digest !== digest) throw conflict();
      if (job.status !== "AWAITING_UPLOAD") return this.view(tx, job);
      const { rows: [stored] } = await tx.query<Job>(
        "UPDATE import_jobs SET status='QUARANTINED',version=version+1,due_at=clock_timestamp(),updated_at=clock_timestamp()"
        + " WHERE tenant_id=$1 AND id=$2 RETURNING *", [owner.tenantId, id]);
      return this.view(tx, stored!);
    });
  }

  preview(scope: Scope, id: string, version: number, key: string, mapping: Mapping) {
    return this.scoped(scope, async (tx, owner) => {
      const fingerprint = hash(JSON.stringify(["preview", id, version, mapping]));
      const replay = await this.replay(tx, owner, key, fingerprint);
      if (replay) return replay;
      const job = await this.job(tx, owner, id);
      if (job.version !== version || !["MAPPING_READY", "READY", "FAILED"].includes(job.status) || !job.columns.length) throw conflict();
      requireMapping(job.kind, job.columns, mapping);
      const { rows: [quota] } = await tx.query<{ active: number }>(
        "SELECT count(*)::int AS active FROM import_jobs WHERE tenant_id=$1 AND expires_at>clock_timestamp()"
        + " AND status IN ('AWAITING_UPLOAD','QUARANTINED','QUEUED','RUNNING')", [owner.tenantId]);
      if (quota!.active >= 2) throw new HttpException("Import quota reached", 429);
      const mappingVersion = (job.mapping_version ?? 0) + 1;
      await tx.query("INSERT INTO import_mappings(tenant_id,job_id,version,mapping) VALUES($1,$2,$3,$4)",
        [owner.tenantId, id, mappingVersion, JSON.stringify(mapping)]);
      await tx.query("DELETE FROM import_rows WHERE tenant_id=$1 AND job_id=$2", [owner.tenantId, id]);
      const { rows: [queued] } = await tx.query<Job>(
        "UPDATE import_jobs SET status='QUEUED',mapping_version=$3,counts=NULL,error_code=NULL,attempts=0,"
        + " version=version+1,due_at=clock_timestamp(),updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2 RETURNING *",
        [owner.tenantId, id, mappingVersion]);
      return this.record(tx, owner, key, fingerprint, queued!);
    });
  }

  cancel(scope: Scope, id: string, version: number) {
    return this.scoped(scope, async (tx, owner) => {
      const job = await this.job(tx, owner, id);
      if (job.status === "CANCELLED" && [job.version, job.version - 1].includes(version)) return this.view(tx, job);
      if (job.version !== version || !["AWAITING_UPLOAD", "QUARANTINED", "MAPPING_READY", "QUEUED", "RUNNING"].includes(job.status)) throw conflict();
      const { rows: [cancelled] } = await tx.query<Job>(
        "UPDATE import_jobs SET status='CANCELLED',lease_until=NULL,version=version+1,updated_at=clock_timestamp()"
        + " WHERE tenant_id=$1 AND id=$2 RETURNING *", [job.tenant_id, id]);
      return this.view(tx, cancelled!);
    });
  }

  private cursorKey(job: Job, status: RowStatus | undefined, row: number) {
    return mac(this.identity.keys.lookup, "import-rows", job.tenant_id, job.id, job.actor_membership_id,
      String(job.mapping_version), status ?? "", String(row));
  }

  rows(scope: Scope, id: string, query: { status?: RowStatus; cursor?: string; limit: number }) {
    return this.scoped(scope, async (tx, owner) => {
      const job = await this.job(tx, owner, id);
      if (job.status !== "READY") throw conflict();
      let after = 0;
      if (query.cursor) {
        const decoded = /^([1-9][0-9]{0,4})\.([a-f0-9]{64})$/.exec(query.cursor);
        if (!decoded || !equal(Buffer.from(decoded[2]!, "hex"), this.cursorKey(job, query.status, Number(decoded[1])))) {
          throw new HttpException({ code: "INVALID_CURSOR", message: "The row cursor is unavailable." }, 400);
        }
        after = Number(decoded[1]);
      }
      const { rows } = await tx.query<PreviewRow>("SELECT row_number AS \"rowNumber\",status,(display_values - 'inventoryBinding') AS \"values\",issues FROM import_rows"
        + " WHERE tenant_id=$1 AND job_id=$2 AND mapping_version=$3 AND row_number>$4"
        + " AND ($5::varchar IS NULL OR status=$5) ORDER BY row_number LIMIT $6",
      [job.tenant_id, id, job.mapping_version, after, query.status ?? null, query.limit + 1]);
      const items = rows.slice(0, query.limit), last = items.at(-1)?.rowNumber;
      return { items, nextCursor: rows.length > query.limit && last ? last + "." + this.cursorKey(job, query.status, last).toString("hex") : null };
    });
  }

  errors(scope: Scope, id: string) {
    return this.scoped(scope, async (tx, owner) => {
      const job = await this.job(tx, owner, id);
      if (job.status !== "READY") throw conflict();
      const { rows } = await tx.query<PreviewRow>(
        'SELECT row_number AS "rowNumber",status,display_values AS "values",issues FROM import_rows'
        + " WHERE tenant_id=$1 AND job_id=$2 AND mapping_version=$3 AND status='REJECTED' ORDER BY row_number",
      [job.tenant_id, id, job.mapping_version]);
      const display = ["sku", "parentSku", "name", "unit", "quantity", "effectiveAt"];
      return [csvLine(["row_number", "field", "error_code", ...display]), ...rows.flatMap(row => row.issues
        .filter(issue => issue.severity === "ERROR")
        .map(issue => csvLine([row.rowNumber, issue.field, issue.code, ...display.map(field => row.values[field] ?? "")])))];
    });
  }

  async expire() {
    const expired = await this.identity.db.transaction(async tx => {
      await tx.query("UPDATE import_jobs SET status='EXPIRED',lease_until=NULL,counts=NULL,columns='[]',error_code=NULL,"
        + " mapping_version=NULL,version=version+1,updated_at=clock_timestamp() WHERE status<>'EXPIRED' AND expires_at<=clock_timestamp()");
      const { rows } = await tx.query<Job>("SELECT * FROM import_jobs WHERE status='EXPIRED'"
        + " AND updated_at<=clock_timestamp()-interval '1 minute' ORDER BY expires_at LIMIT 8");
      return rows;
    });
    for (const job of expired) {
      await withDeadline(2000, signal => this.policy.storage.remove(objectKey(job), signal));
      await this.identity.db.query("DELETE FROM import_jobs WHERE tenant_id=$1 AND id=$2 AND status='EXPIRED'", [job.tenant_id, job.id]);
    }
  }

  async claim(limit: number): Promise<PreviewClaim[]> {
    return this.identity.db.transaction(async tx => {
      await tx.query("UPDATE import_jobs SET status='FAILED',lease_until=NULL,error_code='PROCESSING_UNAVAILABLE',version=version+1,"
        + " updated_at=clock_timestamp() WHERE status='RUNNING' AND lease_until<=clock_timestamp() AND attempts>=3");
      const { rows } = await tx.query<PreviewClaim>(
        "WITH eligible AS (SELECT tenant_id,id,row_number() OVER (PARTITION BY tenant_id ORDER BY due_at,id) AS turn"
        + " FROM import_jobs WHERE expires_at>clock_timestamp() AND attempts<3 AND"
        + " ((status IN ('QUEUED','QUARANTINED') AND due_at<=clock_timestamp()) OR (status='RUNNING' AND lease_until<=clock_timestamp()))),"
        + " claim AS (SELECT j.tenant_id,j.id FROM import_jobs j JOIN eligible e USING (tenant_id,id)"
        + " ORDER BY e.turn,j.due_at,j.id LIMIT $1 FOR UPDATE OF j SKIP LOCKED)"
        + " UPDATE import_jobs j SET status='RUNNING',attempts=attempts+1,generation=generation+1,version=version+1,"
        + " lease_until=clock_timestamp()+interval '30 seconds',updated_at=clock_timestamp() FROM claim c"
        + " WHERE j.tenant_id=c.tenant_id AND j.id=c.id AND j.expires_at>clock_timestamp() AND j.attempts<3"
        + " AND ((j.status IN ('QUEUED','QUARANTINED') AND j.due_at<=clock_timestamp())"
        + " OR (j.status='RUNNING' AND j.lease_until<=clock_timestamp()))"
        + " RETURNING j.tenant_id AS tenant,j.id AS job,j.generation", [limit]);
      return rows;
    });
  }

  async process(claim: PreviewClaim) {
    const existing = await this.identity.db.query<Job>(
      "SELECT * FROM import_jobs WHERE tenant_id=$1 AND id=$2 AND generation=$3 AND status='RUNNING' AND lease_until>clock_timestamp()",
      [claim.tenant, claim.job, claim.generation]);
    const job = existing.rows[0];
    if (!job || !this.policy.entitled(job.tenant_id)) return;
    const observation = apiTelemetry.begin("imports.process");
    try {
      const staged = await observation.run(() => withDeadline(15000, async signal => {
        const bytes = await this.policy.storage.read(objectKey(job), maxBytes, signal);
        if (!bytes || bytes.length !== job.size_bytes || hash(bytes) !== job.digest) return { error: "FILE_INTEGRITY" } as const;
        const verdict = await this.policy.scan(bytes, job.format, signal);
        if (verdict === "rejected") return { error: "SCAN_REJECTED" } as const;
        if (verdict !== "clean") throw new ServiceUnavailableException();
        return { bytes };
      }));
      if ("error" in staged && staged.error) throw new SheetError(staged.error);
      const result = await inspectSheet(staged.bytes!, job.format, AbortSignal.timeout(10000));
      await this.identity.db.transaction(async tx => {
        // The workspace lock serializes publication against scoped commands and tenant lifecycle changes.
        const { rows: [access] } = await tx.query<{ status: string }>(
          "SELECT t.status FROM tenants t JOIN tenant_memberships m ON m.tenant_id=t.id"
          + " WHERE t.id=$1 AND m.id=$2 AND m.user_id=$3 AND m.status='ACTIVE' AND m.kind='OWNER' AND m.verified_at IS NOT NULL FOR SHARE OF t,m",
          [job.tenant_id, job.actor_membership_id, job.actor_user_id]);
        const { rows: [current] } = await tx.query<Job>(
          "SELECT * FROM import_jobs WHERE tenant_id=$1 AND id=$2 AND generation=$3 AND status='RUNNING'"
          + " AND lease_until>clock_timestamp() AND expires_at>clock_timestamp() FOR UPDATE", [job.tenant_id, job.id, job.generation]);
        if (!current) return;
        if (!this.policy.entitled(job.tenant_id) || !access || access.status === "SUSPENDED" || !await this.branch(tx, job.tenant_id, job.branch_id)) {
          throw new SheetError("REFERENCE_UNAVAILABLE");
        }
        if (!job.mapping_version) {
          await tx.query("UPDATE import_jobs SET status='MAPPING_READY',attempts=0,columns=$3,lease_until=NULL,version=version+1,"
            + "updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2", [job.tenant_id, job.id, JSON.stringify(result.columns)]);
          return;
        }
        const { rows: [saved] } = await tx.query<{ mapping: Mapping }>(
          "SELECT mapping FROM import_mappings WHERE tenant_id=$1 AND job_id=$2 AND version=$3",
          [job.tenant_id, job.id, job.mapping_version]);
        if (!saved) throw new SheetError("MAPPING_UNAVAILABLE");
        const authority = await this.policy.readAuthority(tx, { tenantId: job.tenant_id, branchId: job.branch_id }, job.kind);
        const rows = validateRows(job.kind, result, saved.mapping, authority);
        const counts: Counts = { accepted: 0, warnings: 0, rejected: 0 };
        for (const row of rows) {
          if (row.status === "ACCEPTED") counts.accepted++;
          else if (row.status === "WARNING") counts.warnings++;
          else counts.rejected++;
        }
        for (let offset = 0; offset < rows.length; offset += 500) {
          await tx.query('INSERT INTO import_rows(tenant_id,job_id,mapping_version,row_number,status,display_values,issues)'
            + ' SELECT $1,$2,$3,r."rowNumber",r.status,r."values",r.issues FROM jsonb_to_recordset($4::jsonb)'
            + ' AS r("rowNumber" integer,status varchar,"values" jsonb,issues jsonb)',
          [job.tenant_id, job.id, job.mapping_version, JSON.stringify(rows.slice(offset, offset + 500))]);
        }
        const promotion = await tx.query("UPDATE import_jobs SET status='READY',counts=$3,lease_until=NULL,version=version+1,"
          + "updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2 AND lease_until>clock_timestamp() AND expires_at>clock_timestamp() RETURNING id",
        [job.tenant_id, job.id, JSON.stringify(counts)]);
        if (!promotion.rows.length) throw new ServiceUnavailableException();
      });
      observation.end("ok");
    } catch (error) {
      const terminal = error instanceof SheetError;
      observation.end(terminal ? "denied" : "error");
      const status = terminal ? "REJECTED" : job.attempts >= 3 ? "FAILED" : job.mapping_version ? "QUEUED" : "QUARANTINED";
      await this.identity.db.query("UPDATE import_jobs SET status=$4,error_code=$5,lease_until=NULL,version=version+1,"
        + "due_at=clock_timestamp()+interval '1 second',updated_at=clock_timestamp()"
        + " WHERE tenant_id=$1 AND id=$2 AND generation=$3 AND status='RUNNING' AND lease_until>clock_timestamp()",
      [job.tenant_id, job.id, job.generation, status, terminal ? error.code : status === "FAILED" ? "PROCESSING_UNAVAILABLE" : null]);
    }
  }
}
