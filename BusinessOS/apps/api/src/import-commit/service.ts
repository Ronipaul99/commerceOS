import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { RequestContext } from "@businessos/execution-context";
import { delta } from "../audit-history/capture.js";
import type { AuditCapture } from "../audit-history/capture.js";
import type { BranchSettingsService } from "../branch-settings/service.js";
import { invalid, requireMatchingFingerprint } from "../http/contract.js";
import { fields, maxBytes } from "../imports/input.js";
import type { Format, Kind, Mapping } from "../imports/input.js";
import type { ImportFixturePolicy, PreviewClaim } from "../imports/service.js";
import { inspectSheet, SheetError } from "../imports/sheet.js";
import { validatedSourceRows } from "../imports/validation.js";
import { apiTelemetry } from "../observability.js";
import { equal, mac, seal, unseal } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import { withDeadline } from "../security/policy.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { FixtureImportTargets } from "./fixture-targets.js";
import { active, CommitRejected, fingerprint, terminal, versionConflict } from "./model.js";
import type { CommitRow, Decision, Draft, Policy, Receipt, RowState, Write } from "./model.js";

type Scope = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type Source = { id: string; branch_id: string | null; kind: Kind; format: Format; version: number; mapping_version: number;
  digest: string; size_bytes: number; expires_at: Date; counts: { accepted: number; warnings: number; rejected: number } };
type Action = "commit" | "cancel" | "retry" | "reverse";
type Audit = "APPROVED" | "POSTED" | "REVERSED" | "RETRIED" | "CANCELLED" | "FAILED";
type RowsQuery = { limit: number; cursor?: string; status?: RowState };
const chunkSize = 250;
const conflict = (code: string, message: string) => new ConflictException({ code, message });
const sourceChanged = () => new CommitRejected("IMPORT_PREVIEW_CHANGED");

export class ImportCommitService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly policy: ImportFixturePolicy, private readonly targets: FixtureImportTargets, private readonly branches?: BranchSettingsService,
    private readonly auditHistory?: AuditCapture) {}

  private entitled(tenant: string) {
    return this.policy.entitled(tenant) && this.policy.commitEnabled?.(tenant) === true;
  }

  private async scope<T>(scope: Scope, elevation: boolean, run: (tx: Sql, owner: Owner) => Promise<T>) {
    if (!this.entitled(scope.tenantId)) throw new ForbiddenException();
    if (!await this.identity.limit("import-commit:" + scope.tenantId + ":" + scope.principal.id, 120, 60)) {
      throw new HttpException("Too many requests", 429);
    }
    try {
      return await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL lock_timeout = '2000ms'");
        const owner = await this.workspaces.lockOnboarding(tx, scope);
        if (!this.entitled(owner.tenantId) || (elevation && !owner.elevated)) throw new ForbiddenException();
        return run(tx, owner);
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && ["55P03", "57014", "40P01"].includes(String(error.code))) {
        throw new ServiceUnavailableException();
      }
      throw error;
    }
  }

  private async branch(tx: Sql, tenant: string, branch: string | null) {
    return !branch || (await this.branches?.onboardingReferences(tx, tenant, branch))?.branch?.status === "ACTIVE";
  }

  private async source(tx: Sql, tenant: string, membership: string, id: string) {
    const { rows: [row] } = await tx.query<Source>("SELECT * FROM import_jobs WHERE tenant_id=$1 AND actor_membership_id=$2"
      + " AND id=$3 AND status='READY' AND expires_at>clock_timestamp() FOR SHARE", [tenant, membership, id]);
    return row;
  }

  private async receipt(tx: Sql, owner: Owner, id: string) {
    const { rows: [receipt] } = await tx.query<Receipt>("SELECT * FROM import_commits WHERE tenant_id=$1 AND id=$2"
      + " AND actor_membership_id=$3 FOR UPDATE", [owner.tenantId, id, owner.membershipId]);
    if (!receipt || !await this.branch(tx, owner.tenantId, receipt.branch_id)) throw new NotFoundException();
    return receipt;
  }

  private view(row: Receipt, canReverse = false) {
    const canWork = +row.expires_at > +this.identity.now();
    return { commitId: row.id, sourceImportId: row.source_job_id, kind: row.kind, branchReference: row.branch_id,
      status: row.status, version: row.version, approvedCount: row.approved_count, excludedCount: row.excluded_count,
      preparedCount: row.prepared_count, postedCount: row.posted_count, reversedCount: row.reversed_count,
      approvedAt: row.approved_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null,
      errorCode: row.error_code, canCancel: active(row.status) || row.status === "FAILED_RETRYABLE",
      canRetry: canWork && row.status === "FAILED_RETRYABLE", canReverse };
  }

  private reviewView(tenant: string, source: Source) {
    const { accepted, warnings, rejected } = source.counts;
    const allowedPolicies: Policy[] = accepted === 0 ? [] : warnings + rejected > 0 ? ["ELIGIBLE_ROWS_ONLY"] : ["ALL_ROWS"];
    const reviewVersion = mac(this.identity.keys.lookup, "m0208-review-v1", tenant, source.id, source.digest,
      String(source.version), String(source.mapping_version), String(accepted), String(warnings), String(rejected)).toString("hex");
    return { importId: source.id, version: source.version, previewVersion: source.version, mappingVersion: source.mapping_version,
      reviewVersion, eligibleCount: accepted, warningCount: warnings, rejectedCount: rejected,
      allowedPolicies, expiresAt: source.expires_at.toISOString(), kind: source.kind, branchReference: source.branch_id };
  }

  review(scope: Scope, id: string) {
    return this.scope(scope, false, async (tx, owner) => {
      const source = await this.source(tx, owner.tenantId, owner.membershipId, id);
      if (!source || !await this.branch(tx, owner.tenantId, source.branch_id)) throw new NotFoundException();
      const { rows: [existing] } = await tx.query<{ id: string }>("SELECT id FROM import_commits WHERE tenant_id=$1"
        + " AND source_job_id=$2 AND actor_membership_id=$3", [owner.tenantId, id, owner.membershipId]);
      return { ...this.reviewView(owner.tenantId, source), existingCommitId: existing?.id ?? null };
    });
  }

  private async command(tx: Sql, owner: Owner, action: Action, key: string, hash: string) {
    const { rows: [past] } = await tx.query<{ fingerprint: string; commit_id: string }>(
      "SELECT fingerprint,commit_id FROM import_commit_commands"
      + " WHERE tenant_id=$1 AND actor_membership_id=$2 AND action=$3 AND idempotency_key=$4",
    [owner.tenantId, owner.membershipId, action, key]);
    if (!past) return;
    requireMatchingFingerprint(past.fingerprint, hash);
    return this.receipt(tx, owner, past.commit_id);
  }

  private async remember(tx: Sql, owner: Owner, action: Action, key: string, hash: string, receipt: Receipt) {
    await tx.query("INSERT INTO import_commit_commands(tenant_id,actor_membership_id,actor_user_id,action,idempotency_key,fingerprint,commit_id)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7)", [owner.tenantId, owner.membershipId, owner.userId, action, key, hash, receipt.id]);
  }

  private async audit(tx: Sql, receipt: Receipt, action: Audit, reason: string | null = null, previous?: Receipt, requestId?: string) {
    await tx.query("INSERT INTO import_commit_audit(tenant_id,commit_id,version,action,actor_membership_id,actor_user_id,reason_code)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7)", [receipt.tenant_id, receipt.id, receipt.version, action,
      receipt.actor_membership_id, receipt.actor_user_id, reason]);
    await this.auditHistory?.append(tx, { tenantId: receipt.tenant_id, branchId: receipt.branch_id, action: `IMPORT_${action}`,
      actor: { kind: "MEMBER", memberId: receipt.actor_membership_id, userId: receipt.actor_user_id },
      resourceId: receipt.id, requestId: requestId ?? receipt.id, sourceVersion: receipt.version,
      reason: action === "APPROVED" ? "IMPORT_APPROVED" : action === "REVERSED" ? "IMPORT_ERROR" : "IMPORT_STATUS",
      changes: [...delta("status", previous?.status ?? null, receipt.status), ...delta("version", previous?.version ?? null, receipt.version)] });
  }

  private async requireCapacity(tx: Sql, tenant: string) {
    const { rows: [quota] } = await tx.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM import_commits WHERE tenant_id=$1 AND status IN ('QUEUED','PREPARING')", [tenant]);
    if (quota!.count >= 2) throw new HttpException("Import commitment quota reached", 429);
  }

  admit(scope: Scope, id: string, request: Write, selection: Decision) {
    return this.scope(scope, true, async (tx, owner) => {
      const hash = fingerprint([id, request.version, selection]);
      const prior = await this.command(tx, owner, "commit", request.key, hash);
      if (prior) return this.view(prior);
      const { rows: [existing] } = await tx.query<{ id: string }>("SELECT id FROM import_commits WHERE tenant_id=$1"
        + " AND source_job_id=$2 AND actor_membership_id=$3", [owner.tenantId, id, owner.membershipId]);
      if (existing) throw conflict("IMPORT_ALREADY_APPROVED", "This import already has a receipt.");
      const source = await this.source(tx, owner.tenantId, owner.membershipId, id);
      if (!source || !await this.branch(tx, owner.tenantId, source.branch_id)) throw new NotFoundException();
      const review = this.reviewView(owner.tenantId, source);
      if (request.version !== source.version || selection.reviewVersion !== review.reviewVersion) throw versionConflict();
      if (!review.allowedPolicies.includes(selection.policy)
          || selection.excludedCount !== review.warningCount + review.rejectedCount) {
        throw new HttpException({ code: "IMPORT_EXCLUSION_MISMATCH", message: "Confirm the eligible rows and the exact exclusion count." }, 422);
      }
      await this.requireCapacity(tx, owner.tenantId);
      const { rows: [receipt] } = await tx.query<Receipt>("INSERT INTO import_commits(tenant_id,id,source_job_id,branch_id,kind,"
        + "actor_membership_id,actor_user_id,preview_version,mapping_version,source_digest,review_version,policy,status,"
        + "approved_count,excluded_count,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'QUEUED',$13,$14,"
        + "LEAST($15::timestamptz,clock_timestamp()+interval '15 minutes')) RETURNING *",
      [owner.tenantId, randomUUID(), id, source.branch_id, source.kind, owner.membershipId, owner.userId, source.version,
        source.mapping_version, source.digest, review.reviewVersion, selection.policy, review.eligibleCount, selection.excludedCount, source.expires_at]);
      const { rows: approvedRows } = await tx.query<{ status: RowState }>("INSERT INTO import_commit_rows(tenant_id,commit_id,row_number,status,issues)"
        + " SELECT tenant_id,$4,row_number,CASE WHEN status='ACCEPTED' THEN 'PENDING' ELSE 'EXCLUDED' END,issues"
        + " FROM import_rows WHERE tenant_id=$1 AND job_id=$2 AND mapping_version=$3 RETURNING status",
      [owner.tenantId, id, source.mapping_version, receipt!.id]);
      if (approvedRows.length !== review.eligibleCount + selection.excludedCount
          || approvedRows.filter(row => row.status === "PENDING").length !== review.eligibleCount) throw versionConflict();
      await this.audit(tx, receipt!, "APPROVED", null, undefined, request.requestId);
      await this.remember(tx, owner, "commit", request.key, hash, receipt!);
      return this.view(receipt!);
    });
  }

  get(scope: Scope, id: string) {
    return this.scope(scope, false, async (tx, owner) => {
      const receipt = await this.receipt(tx, owner, id);
      return this.view(receipt, owner.elevated && terminal(receipt.status) && await this.targets.reversible(tx, receipt));
    });
  }

  private cursor(receipt: Receipt, filter: RowState | undefined, row: number) {
    return mac(this.identity.keys.lookup, "m0208-rows", receipt.tenant_id, receipt.id, String(receipt.version), filter ?? "", String(row));
  }

  rows(scope: Scope, id: string, input: RowsQuery) {
    return this.scope(scope, false, async (tx, owner) => {
      const receipt = await this.receipt(tx, owner, id);
      let after = 0;
      if (input.cursor) {
        const parts = /^([1-9][0-9]{0,4})\.([a-f0-9]{64})$/.exec(input.cursor);
        if (!parts || !equal(Buffer.from(parts[2]!, "hex"), this.cursor(receipt, input.status, Number(parts[1])))) invalid("cursor");
        after = Number(parts[1]);
      }
      const { rows } = await tx.query<CommitRow>("SELECT row_number,status,issues,destination_id,movement_id FROM import_commit_rows"
        + " WHERE tenant_id=$1 AND commit_id=$2 AND row_number>$3 AND ($4::varchar IS NULL OR status=$4) ORDER BY row_number LIMIT $5",
      [receipt.tenant_id, id, after, input.status ?? null, input.limit + 1]);
      const items = rows.slice(0, input.limit).map(row => ({ rowNumber: row.row_number, status: row.status,
        issues: row.issues, destinationId: row.destination_id, movementId: row.movement_id }));
      const last = items.at(-1)?.rowNumber;
      return { items, nextCursor: last && rows.length > input.limit ? last + "." + this.cursor(receipt, input.status, last).toString("hex") : null };
    });
  }

  change(scope: Scope, id: string, action: Exclude<Action, "commit">, request: Write) {
    return this.scope(scope, action !== "cancel", async (tx, owner) => {
      const hash = fingerprint([id, request.version]);
      const past = await this.command(tx, owner, action, request.key, hash);
      if (past) return this.view(past);
      const receipt = await this.receipt(tx, owner, id);
      if (receipt.version !== request.version) throw versionConflict();
      let next: Receipt;
      switch (action) {
        case "cancel":
          if (!active(receipt.status) && receipt.status !== "FAILED_RETRYABLE") throw versionConflict();
          next = await this.transition(tx, receipt, "CANCELLED");
          await this.discard(tx, next);
          await this.audit(tx, next, "CANCELLED", null, receipt, request.requestId);
          break;
        case "retry":
          if (receipt.status !== "FAILED_RETRYABLE" || +receipt.expires_at <= +this.identity.now()) throw versionConflict();
          await this.requireCapacity(tx, owner.tenantId);
          next = await this.transition(tx, receipt, "QUEUED");
          await this.audit(tx, next, "RETRIED", null, receipt, request.requestId);
          break;
        case "reverse":
          if (!terminal(receipt.status)) throw versionConflict();
          try { await this.targets.reverse(tx, receipt, request.requestId); }
          catch (error) {
            if (error instanceof CommitRejected) throw conflict(error.code, "A referenced result requires a separate correction.");
            throw error;
          }
          await tx.query("UPDATE import_commit_rows SET status='REVERSED' WHERE tenant_id=$1 AND commit_id=$2 AND status='POSTED'",
            [receipt.tenant_id, id]);
          next = await this.transition(tx, receipt, "REVERSED");
          await this.audit(tx, next, "REVERSED", "IMPORT_ERROR", receipt, request.requestId);
          await this.targets.publish(tx, next, "reversed");
          break;
      }
      await this.remember(tx, owner, action, request.key, hash, next);
      return this.view(next);
    });
  }

  private async transition(tx: Sql, receipt: Receipt, state: "CANCELLED" | "QUEUED" | "REVERSED") {
    const { rows: [updated] } = await tx.query<Receipt>("UPDATE import_commits SET status=$3,version=version+1,lease_until=NULL,error_code=NULL,"
      + " due_at=clock_timestamp(),attempts=$4,reversed_count=$5 WHERE tenant_id=$1 AND id=$2 RETURNING *",
    [receipt.tenant_id, receipt.id, state, state === "QUEUED" ? 0 : receipt.attempts,
      state === "REVERSED" ? receipt.posted_count : receipt.reversed_count]);
    return updated!;
  }

  private async discard(tx: Sql, receipt: Receipt) {
    await tx.query("UPDATE import_commit_rows SET payload=NULL WHERE tenant_id=$1 AND commit_id=$2 AND payload IS NOT NULL",
      [receipt.tenant_id, receipt.id]);
  }

  async expire() {
    const { rows: tenants } = await this.identity.db.query<{ tenant_id: string }>(
      "SELECT DISTINCT tenant_id FROM import_commits WHERE"
      + " (status IN ('QUEUED','PREPARING','FAILED_RETRYABLE') AND expires_at<=clock_timestamp())"
      + " OR (status='PREPARING' AND lease_until<=clock_timestamp() AND attempts>=3) ORDER BY tenant_id LIMIT 20");
    for (const { tenant_id: tenant } of tenants) {
      await this.identity.db.transaction(async tx => {
        // Audit foreign keys acquire membership locks. Use the workspace lock order before holding receipt locks.
        await tx.query("SET LOCAL lock_timeout = '1200ms'");
        await tx.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE", [tenant]);
        const { rows: expired } = await tx.query<Receipt>("UPDATE import_commits SET status='FAILED_NEEDS_REVIEW',"
          + "error_code='IMPORT_APPROVAL_EXPIRED',lease_until=NULL,version=version+1"
          + " WHERE tenant_id=$1 AND status IN ('QUEUED','PREPARING','FAILED_RETRYABLE') AND expires_at<=clock_timestamp() RETURNING *", [tenant]);
        for (const receipt of expired) {
          await this.discard(tx, receipt);
          await this.audit(tx, receipt, "FAILED", receipt.error_code);
        }
        const { rows: exhausted } = await tx.query<Receipt>("UPDATE import_commits SET status='FAILED_RETRYABLE',"
          + "error_code='IMPORT_WORKER_INTERRUPTED',lease_until=NULL,version=version+1"
          + " WHERE tenant_id=$1 AND status='PREPARING' AND lease_until<=clock_timestamp() AND attempts>=3 RETURNING *", [tenant]);
        for (const receipt of exhausted) await this.audit(tx, receipt, "FAILED", receipt.error_code);
      });
    }
  }

  async claim(limit: number): Promise<PreviewClaim[]> {
    return this.identity.db.transaction(async tx => {
      const { rows } = await tx.query<PreviewClaim>("WITH eligible AS (SELECT tenant_id,id,row_number()"
        + " OVER (PARTITION BY tenant_id ORDER BY due_at,id) AS turn FROM import_commits WHERE expires_at>clock_timestamp()"
        + " AND attempts<3 AND ((status='QUEUED' AND due_at<=clock_timestamp()) OR (status='PREPARING' AND lease_until<=clock_timestamp()))),"
        + " claimed AS (SELECT j.tenant_id,j.id FROM import_commits j JOIN eligible e USING(tenant_id,id)"
        + " ORDER BY e.turn,j.due_at,j.id LIMIT $1 FOR UPDATE OF j SKIP LOCKED)"
        + " UPDATE import_commits j SET status='PREPARING',generation=generation+1,attempts=attempts+1,"
        + " version=version+1,lease_until=clock_timestamp()+interval '60 seconds' FROM claimed c"
        + " WHERE j.tenant_id=c.tenant_id AND j.id=c.id AND j.expires_at>clock_timestamp() AND j.attempts<3"
        + " AND ((j.status='QUEUED' AND j.due_at<=clock_timestamp()) OR (j.status='PREPARING' AND j.lease_until<=clock_timestamp()))"
        + " RETURNING j.tenant_id AS tenant,j.id AS job,j.generation", [limit]);
      return rows;
    });
  }

  private async workerReceipt(tx: Sql, claim: PreviewClaim) {
    const { rows: [receipt] } = await tx.query<Receipt>("SELECT * FROM import_commits WHERE tenant_id=$1 AND id=$2"
      + " AND generation=$3 AND status='PREPARING' AND expires_at>clock_timestamp() AND lease_until>clock_timestamp() FOR UPDATE",
    [claim.tenant, claim.job, claim.generation]);
    return receipt;
  }

  private async assertSource(tx: Sql, receipt: Receipt) {
    const source = await this.source(tx, receipt.tenant_id, receipt.actor_membership_id, receipt.source_job_id);
    if (!source || source.version !== receipt.preview_version || source.digest !== receipt.source_digest
        || source.mapping_version !== receipt.mapping_version
        || this.reviewView(receipt.tenant_id, source).reviewVersion !== receipt.review_version) throw sourceChanged();
    return source;
  }

  private payloadPurpose(receipt: Receipt, row: number) {
    return "import-commit:" + receipt.tenant_id + ":" + receipt.id + ":" + row;
  }

  private async prepare(receipt: Receipt, claim: PreviewClaim) {
    const [source, mapping, approved, authority] = await this.identity.db.transaction(async tx => {
      const source = await this.assertSource(tx, receipt);
      const { rows: [mapping] } = await tx.query<{ mapping: Mapping }>("SELECT mapping FROM import_mappings"
        + " WHERE tenant_id=$1 AND job_id=$2 AND version=$3", [receipt.tenant_id, source.id, source.mapping_version]);
      const { rows } = await tx.query<{ row_number: number; display_values: Record<string, string> }>(
        "SELECT c.row_number,p.display_values FROM import_commit_rows c JOIN import_rows p"
        + " ON p.tenant_id=c.tenant_id AND p.job_id=$3 AND p.mapping_version=$4 AND p.row_number=c.row_number"
        + " WHERE c.tenant_id=$1 AND c.commit_id=$2 AND c.status='PENDING' AND p.status='ACCEPTED' ORDER BY c.row_number",
      [receipt.tenant_id, receipt.id, source.id, source.mapping_version]);
      const authority = await this.targets.authority(tx, { tenantId: receipt.tenant_id, branchId: receipt.branch_id }, receipt.kind);
      return [source, mapping?.mapping, new Map(rows.map(row => [row.row_number, row.display_values])), authority] as const;
    });
    if (!mapping) throw sourceChanged();
    const bytes = await withDeadline(8000, signal =>
      this.policy.storage.read("imports/" + receipt.tenant_id + "/" + source.id, maxBytes, signal));
    if (!bytes || bytes.length !== source.size_bytes || createHash("sha256").update(bytes).digest("hex") !== source.digest) {
      throw new CommitRejected("IMPORT_SOURCE_UNAVAILABLE");
    }
    const scan = await withDeadline(8000, signal => this.policy.scan(bytes, source.format, signal));
    if (scan !== "clean") throw new CommitRejected("IMPORT_SOURCE_UNAVAILABLE");
    const sheet = await inspectSheet(bytes, source.format, AbortSignal.timeout(10000));
    const rows = validatedSourceRows(receipt.kind, sheet, mapping, authority).filter(row => approved.has(row.preview.rowNumber));
    if (rows.length !== approved.size || rows.some(row => row.preview.status !== "ACCEPTED"
        || !isDeepStrictEqual(row.preview.values, approved.get(row.preview.rowNumber)))) throw sourceChanged();
    for (let offset = 0; offset < rows.length; offset += chunkSize) {
      const prepared = rows.slice(offset, offset + chunkSize).map(row => ({ row: row.preview.rowNumber, hash: fingerprint(row),
        payload: seal(this.identity.keys.sealing, this.payloadPurpose(receipt, row.preview.rowNumber), row).toString("base64") }));
      const stored = await this.identity.db.transaction(async tx => {
        const current = await this.workerReceipt(tx, claim);
        if (!current) return false;
        await this.assertSource(tx, current);
        const { rows } = await tx.query("UPDATE import_commit_rows AS r SET status='PREPARED',row_hash=s.hash,payload=decode(s.payload,'base64')"
          + " FROM jsonb_to_recordset($3::jsonb) AS s(row integer,hash text,payload text)"
          + " WHERE r.tenant_id=$1 AND r.commit_id=$2 AND r.row_number=s.row AND r.status='PENDING' RETURNING row_number",
        [current.tenant_id, current.id, JSON.stringify(prepared)]);
        await tx.query("UPDATE import_commits SET prepared_count=prepared_count+$3,lease_until=clock_timestamp()+interval '60 seconds',"
          + "version=version+1 WHERE tenant_id=$1 AND id=$2", [current.tenant_id, current.id, rows.length]);
        return true;
      });
      if (!stored) return;
    }
  }

  private async post(claim: PreviewClaim) {
    return this.identity.db.transaction(async tx => {
      await tx.query("SET LOCAL lock_timeout = '1200ms'");
      const { rows: [tenant] } = await tx.query<{ status: string }>("SELECT status FROM tenants WHERE id=$1 FOR UPDATE", [claim.tenant]);
      const receipt = await this.workerReceipt(tx, claim);
      if (!receipt) return;
      const { rows: [owner] } = await tx.query("SELECT id FROM tenant_memberships WHERE tenant_id=$1 AND id=$2 AND user_id=$3"
        + " AND kind='OWNER' AND status='ACTIVE' AND verified_at IS NOT NULL FOR SHARE",
      [receipt.tenant_id, receipt.actor_membership_id, receipt.actor_user_id]);
      if (!tenant || tenant.status === "SUSPENDED" || !owner || !this.entitled(receipt.tenant_id)
          || !await this.branch(tx, receipt.tenant_id, receipt.branch_id)) throw new CommitRejected("IMPORT_APPROVAL_REVOKED");
      if (receipt.approved_count !== receipt.prepared_count) throw sourceChanged();
      await this.assertSource(tx, receipt);
      const { rows } = await tx.query<CommitRow>("SELECT * FROM import_commit_rows"
        + " WHERE tenant_id=$1 AND commit_id=$2 AND status='PREPARED' ORDER BY row_number", [receipt.tenant_id, receipt.id]);
      if (rows.length !== receipt.approved_count) throw sourceChanged();
      const drafts = rows.map(row => {
        if (!row.payload) throw sourceChanged();
        const draft = unseal<Draft>(this.identity.keys.sealing, this.payloadPurpose(receipt, row.row_number), row.payload);
        if (fingerprint(draft) !== row.row_hash) throw sourceChanged();
        return draft;
      });
      const authority = await this.targets.authority(tx, { tenantId: receipt.tenant_id, branchId: receipt.branch_id }, receipt.kind);
      const columns = [...fields[receipt.kind].required, ...fields[receipt.kind].optional];
      const mapping = columns.map((field, columnIndex) => ({ field, columnIndex }));
      const current = validatedSourceRows(receipt.kind, { columns, rows: drafts.map(row => ({ number: row.preview.rowNumber,
        cells: columns.map(name => ({ text: row.draft[name] ?? "" })) })) }, mapping, authority);
      if (current.some((row, index) => row.preview.status !== "ACCEPTED" || fingerprint(row.preview.values) !== fingerprint(drafts[index]!.preview.values))) {
        throw new CommitRejected("IMPORT_POSTING_CONFLICT");
      }
      current.sort((a, b) => (a.draft.locationRef ?? "").localeCompare(b.draft.locationRef ?? "")
        || (a.draft.sku ?? a.draft.reference ?? "").localeCompare(b.draft.sku ?? b.draft.reference ?? ""));
      for (const draft of current) {
        const effect = await this.targets.post(tx, receipt, draft, authority);
        await tx.query("UPDATE import_commit_rows SET status='POSTED',payload=NULL,destination_id=$4,movement_id=$5"
          + " WHERE tenant_id=$1 AND commit_id=$2 AND row_number=$3 AND status='PREPARED'",
        [receipt.tenant_id, receipt.id, draft.preview.rowNumber, effect.destination, effect.movement]);
      }
      const { rows: [posted] } = await tx.query<Receipt>("UPDATE import_commits SET status=$3,completed_at=clock_timestamp(),"
        + " posted_count=approved_count,lease_until=NULL,version=version+1,error_code=NULL WHERE tenant_id=$1 AND id=$2"
        + " AND lease_until>clock_timestamp() AND expires_at>clock_timestamp() RETURNING *",
      [receipt.tenant_id, receipt.id, receipt.excluded_count ? "COMMITTED_WITH_EXCLUSIONS" : "COMMITTED"]);
      if (!posted) throw new CommitRejected("IMPORT_APPROVAL_EXPIRED");
      await this.audit(tx, posted, "POSTED", null, receipt);
      await this.targets.publish(tx, posted, "completed");
    });
  }

  async process(claim: PreviewClaim) {
    const receipt = await this.identity.db.transaction(tx => this.workerReceipt(tx, claim));
    if (!receipt) return;
    const observation = apiTelemetry.begin("imports.commit");
    try {
      await observation.run(async () => {
        if (!this.entitled(receipt.tenant_id)) throw new CommitRejected("IMPORT_APPROVAL_REVOKED");
        if (receipt.prepared_count < receipt.approved_count) await this.prepare(receipt, claim);
        await this.post(claim);
      });
      observation.end("ok");
    } catch (error) {
      const rejection = error instanceof CommitRejected || error instanceof SheetError;
      observation.end(rejection ? "denied" : "error");
      const code = error instanceof CommitRejected ? error.code
        : error instanceof SheetError ? "IMPORT_SOURCE_UNAVAILABLE" : "IMPORT_WORKER_INTERRUPTED";
      await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL lock_timeout = '1200ms'");
        await tx.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE", [claim.tenant]);
        const current = await this.workerReceipt(tx, claim);
        if (!current) return;
        const state = rejection ? "FAILED_NEEDS_REVIEW" : current.attempts >= 3 ? "FAILED_RETRYABLE" : "QUEUED";
        const { rows: [updated] } = await tx.query<Receipt>("UPDATE import_commits SET status=$3,error_code=$4,lease_until=NULL,"
          + "due_at=clock_timestamp()+interval '1 second',version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING *",
        [current.tenant_id, current.id, state, state === "QUEUED" ? null : code]);
        if (rejection) await this.discard(tx, updated!);
        if (state !== "QUEUED") await this.audit(tx, updated!, "FAILED", code, current);
      });
    }
  }
}
