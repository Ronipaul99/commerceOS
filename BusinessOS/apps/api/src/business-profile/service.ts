import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { RequestContext } from "@businessos/execution-context";
import { delta } from "../audit-history/capture.js";
import type { AuditCapture } from "../audit-history/capture.js";
import { invalid, requireCurrentVersion } from "../http/contract.js";
import { apiTelemetry } from "../observability.js";
import { equal, mac, seal } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { invalidSettings } from "./input.js";
import type { profileDecision, profileProposal } from "./input.js";

type Scope = RequestContext["auth"];
type Input = ReturnType<typeof profileProposal>;
type Decision = ReturnType<typeof profileDecision>;
type Profile = Input["profile"];
type QueryPage = { limit: number; cursor?: string };
type ProposalStatus = "PENDING" | "PUBLISHED" | "REJECTED" | "WITHDRAWN";
type ProtectedField = "taxRegistration" | "bankInstructions";
type ProtectedChange = { field: ProtectedField; outcome: "CHANGED" | "CLEARED" };
type Capability = { read: boolean; propose: boolean; submitProtected: boolean; review: boolean; reviewProtected: boolean; viewProtectedIndicators: boolean };
export type BusinessProfilePolicy = (tx: Sql, tenantId: string, membershipId: string) => Promise<
  { capabilities: Capability; countryCodes: readonly string[] } | undefined
>;
type Context = { tx: Sql; tenantId: string; membershipId: string; userId: string; revision: string; countries: readonly string[];
  canPropose: boolean; canSubmitProtected: boolean; canReview: boolean; canReviewProtected: boolean; canViewProtectedIndicators: boolean };
type Stored = { profile: Profile; tax_registration: Buffer | null; bank_instructions: Buffer | null; protected_key_id: string | null };
type Version = Stored & { version: number; baseline_version: number | null; effective_at: Date; published_at: Date;
  maker_membership_id: string; reviewer_membership_id: string; proposal_id: string };
type Proposal = Stored & { id: string; baseline_version: number | null; requested_effective_at: Date | null; created_at: Date;
  decided_at: Date | null; status: ProposalStatus; revision: number; maker_user_id: string; requires_distinct_reviewer: boolean;
  protected_changes: ProtectedField[]; decision_reason: Decision["reason"] | null };
type Difference = { field: string; before: string | null; after: string | null };
type VersionView = ReturnType<typeof versionView>;
type ProposalView = { id: string; revision: number; baselineVersion: number | null; requestedEffectiveAt: string | null;
  createdAt: string; decidedAt: string | null; status: ProposalStatus; decisionReason: Decision["reason"] | null;
  requiresDistinctReviewer: boolean; canDecide: boolean; canWithdraw: boolean; changes: Difference[]; protectedChanges: ProtectedChange[] };
type Command = { proposal: ProposalView; published: VersionView | null };

const protectedKeyId = "m025-fixture-v1";
const defaults = { taxPosture: "UNDECLARED", invoicePrefixPreference: null, paymentPreference: "UNSET" } as const;
const decisionStatus = { PUBLISH: "PUBLISHED", REJECT: "REJECTED", WITHDRAW: "WITHDRAWN" } as const;
const conflict = (code: string, message: string) => new ConflictException({ code, message });
const verify = (allowed: boolean) => { if (!allowed) throw new ForbiddenException(); };

function versionView(row: Version) {
  return { version: row.version, effectiveAt: row.effective_at.toISOString(), publishedAt: row.published_at.toISOString(), profile: row.profile,
    taxFeaturesEnabled: false as const, protectedIndicators: { taxRegistration: row.tax_registration ? "PRESENT" : "ABSENT",
      bankInstructions: row.bank_instructions ? "PRESENT" : "ABSENT" } };
}

function projectedVersion(row: VersionView | null, allowed: boolean) {
  return row ? { ...row, protectedIndicators: allowed ? row.protectedIndicators : null } : null;
}

function label(value: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  const a = value as Profile["legalAddress"];
  return [a.line1, a.line2, a.city, a.region, a.postalCode, a.countryCode].filter(Boolean).join(", ");
}

function differences(prior: Profile | undefined, next: Profile) {
  return (Object.keys(next) as (keyof Profile)[]).filter(field => !isDeepStrictEqual(prior?.[field] ?? null, next[field]))
    .map(field => ({ field, before: label(prior?.[field]), after: label(next[field]) }));
}

function protectedDiff(row: Stored, fields: ProtectedField[]): ProtectedChange[] {
  return fields.map(field => ({ field, outcome: (field === "taxRegistration" ? row.tax_registration : row.bank_instructions) ? "CHANGED" : "CLEARED" }));
}

function proposalView(context: Context, row: Proposal, prior?: Profile): ProposalView {
  const own = context.userId === row.maker_user_id;
  return { id: row.id, revision: row.revision, baselineVersion: row.baseline_version,
    requestedEffectiveAt: row.requested_effective_at?.toISOString() ?? null, createdAt: row.created_at.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null, status: row.status, decisionReason: row.decision_reason,
    requiresDistinctReviewer: row.requires_distinct_reviewer,
    canDecide: row.status === "PENDING" && context.canReview && (!row.requires_distinct_reviewer || context.canReviewProtected && !own),
    canWithdraw: row.status === "PENDING" && own && context.canPropose, changes: differences(prior, row.profile),
    protectedChanges: protectedDiff(row, row.protected_changes) };
}

function projectedProposal(view: ProposalView, allowed: boolean) {
  return { ...view, protectedChanges: allowed ? view.protectedChanges : [] };
}

const unavailableCodes = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "40P01", "40001"]);

export class BusinessProfileService {
  private readonly secret: Buffer;
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService, private readonly policy: BusinessProfilePolicy,
    private readonly auditHistory?: AuditCapture) {
    this.secret = mac(identity.options.keys.sealing, "business-profile-fixture");
  }

  current(scope: Scope) {
    return this.run(scope, false, async context => {
      const latest = await this.latest(context);
      const effective = latest ? await this.effectiveVersion(context.tx, context.tenantId, await this.databaseTime(context)) : undefined;
      const { canPropose, canSubmitProtected, canReview, canReviewProtected, canViewProtectedIndicators } = context;
      return { current: projectedVersion(effective ? versionView(effective) : null, canViewProtectedIndicators),
        latest: projectedVersion(latest ? versionView(latest) : null, canViewProtectedIndicators),
        capabilities: { canPropose, canSubmitProtected, canReview, canReviewProtected, canViewProtectedIndicators } };
    });
  }

  history(scope: Scope, query: QueryPage) {
    return this.run(scope, false, async context => {
      const key = this.cursor(context, "history", query.cursor);
      const { rows } = await context.tx.query<Version & { previous_profile: Profile | null; protected_changes: ProtectedField[] }>(
        `SELECT v.*,prev.profile AS previous_profile,p.protected_changes FROM business_profile_versions v
         JOIN business_profile_proposals p ON p.tenant_id=v.tenant_id AND p.id=v.proposal_id
         LEFT JOIN business_profile_versions prev ON prev.tenant_id=v.tenant_id AND prev.version=v.baseline_version
         WHERE v.tenant_id=$1 AND ($2::integer IS NULL OR v.version < $2) ORDER BY v.version DESC LIMIT $3`,
        [context.tenantId, key, query.limit + 1]);
      const items = rows.slice(0, query.limit).map(row => ({
        version: projectedVersion(versionView(row), context.canViewProtectedIndicators)!, makerMembershipId: row.maker_membership_id,
        reviewerMembershipId: row.reviewer_membership_id, decidedAt: row.published_at, changes: differences(row.previous_profile ?? undefined, row.profile),
        protectedChanges: context.canViewProtectedIndicators ? protectedDiff(row, row.protected_changes) : [],
      }));
      return { items, nextCursor: rows.length > query.limit ? this.encode(context, "history", String(rows[query.limit - 1]!.version)) : null };
    });
  }

  proposals(scope: Scope, query: QueryPage) {
    return this.run(scope, false, async context => {
      verify(context.canPropose || context.canReview);
      const key = this.cursor(context, "proposals", query.cursor);
      const { rows } = await context.tx.query<Proposal & { previous_profile: Profile | null }>(
        `SELECT p.*,prev.profile AS previous_profile FROM business_profile_proposals p
         LEFT JOIN business_profile_versions prev ON prev.tenant_id=p.tenant_id AND prev.version=p.baseline_version
         WHERE p.tenant_id=$1 AND (($2 AND p.maker_user_id=$3) OR ($4 AND ($5 OR NOT p.requires_distinct_reviewer)))
         AND ($6::uuid IS NULL OR (p.created_at,p.id) < (
           SELECT created_at,id FROM business_profile_proposals WHERE tenant_id=$1 AND id=$6))
         ORDER BY p.created_at DESC,p.id DESC LIMIT $7`, [context.tenantId, context.canPropose, context.userId, context.canReview,
          context.canReviewProtected, key, query.limit + 1]);
      const items = rows.slice(0, query.limit).map(row => projectedProposal(proposalView(context, row,
        row.previous_profile ?? undefined), context.canViewProtectedIndicators));
      return { items, nextCursor: rows.length > query.limit ? this.encode(context, "proposals", rows[query.limit - 1]!.id) : null };
    });
  }

  propose(scope: Scope, key: string, requestId: string, input: Input) {
    return this.run(scope, true, async context => {
      verify(context.canPropose);
      verify(context.canSubmitProtected || input.taxRegistration.mode === "KEEP" && input.bankInstructions.mode === "KEEP");
      const result = await this.command(context, key, ["PROPOSE", input], async () => {
        const latest = await this.baseline(context, input.baselineVersion);
        const { legalAddress, billingAddress } = input.profile;
        if (!context.countries.includes(legalAddress.countryCode)) invalidSettings("legalAddress.countryCode");
        if (billingAddress && !context.countries.includes(billingAddress.countryCode)) invalidSettings("billingAddress.countryCode");
        const now = await this.databaseTime(context);
        this.cutover(input.requestedEffectiveAt, latest, now);
        if (latest?.protected_key_id && latest.protected_key_id !== protectedKeyId) throw new ServiceUnavailableException();
        const [tax, bank] = [
          this.protect(context.tenantId, "taxRegistration", input.taxRegistration, latest?.tax_registration),
          this.protect(context.tenantId, "bankInstructions", input.bankInstructions, latest?.bank_instructions),
        ];
        const changed: ProtectedField[] = [];
        if (tax.changed) changed.push("taxRegistration");
        if (bank.changed) changed.push("bankInstructions");
        if (latest && !changed.length && isDeepStrictEqual(latest.profile, input.profile)) invalidSettings("profile");
        const base = latest?.profile ?? defaults;
        const needsReviewer = changed.length > 0 || base.taxPosture !== input.profile.taxPosture ||
          base.invoicePrefixPreference !== input.profile.invoicePrefixPreference || base.paymentPreference !== input.profile.paymentPreference;
        verify(!needsReviewer || context.canSubmitProtected);
        const { rows: [proposal] } = await context.tx.query<Proposal>(
          `INSERT INTO business_profile_proposals(tenant_id,id,baseline_version,requested_effective_at,profile,tax_registration,bank_instructions,
           protected_key_id,protected_changes,requires_distinct_reviewer,maker_membership_id,maker_user_id)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [context.tenantId, randomUUID(), input.baselineVersion, input.requestedEffectiveAt, JSON.stringify(input.profile), tax.value, bank.value,
            tax.value || bank.value ? protectedKeyId : null, changed, needsReviewer, context.membershipId, context.userId]);
        await this.audit(context, proposal!.id, requestId, "SUBMITTED");
        return { proposal: proposalView(context, proposal!, latest?.profile), published: null };
      });
      verify(!result.proposal.requiresDistinctReviewer || context.canSubmitProtected);
      return projectedProposal(result.proposal, context.canViewProtectedIndicators);
    });
  }

  decide(scope: Scope, key: string, requestId: string, id: string, version: string | undefined, decision: Decision) {
    return this.run(scope, true, async context => {
      const withdraw = decision.action === "WITHDRAW";
      verify(withdraw ? context.canPropose : context.canReview);
      const { rows: [proposal] } = await context.tx.query<Proposal>("SELECT * FROM business_profile_proposals WHERE tenant_id=$1 AND id=$2", [context.tenantId, id]);
      if (!proposal) throw new NotFoundException();
      const own = proposal.maker_user_id === context.userId;
      verify(withdraw ? own : !proposal.requires_distinct_reviewer || context.canReviewProtected && !own);
      const result = await this.command(context, key, ["DECIDE", id, version, decision], async () => {
        requireCurrentVersion(version, proposal.revision);
        if (proposal.status !== "PENDING") throw conflict("PROPOSAL_ALREADY_DECIDED", "This proposal has already been decided.");
        const now = await this.databaseTime(context);
        const action = decisionStatus[decision.action];
        const baseline = proposal.baseline_version === null ? undefined : await this.version(context, proposal.baseline_version);
        const { rows: [decided] } = await context.tx.query<Proposal>(
          `UPDATE business_profile_proposals SET status=$3,revision=revision+1,decided_at=$4,decision_reason=$5,
           reviewer_membership_id=$6,reviewer_user_id=$7 WHERE tenant_id=$1 AND id=$2 RETURNING *`,
          [context.tenantId, id, action, now, decision.reason, context.membershipId, context.userId]);
        const published = action === "PUBLISHED" ? await this.publish(context, decided!, now) : undefined;
        await this.audit(context, id, requestId, action, decision.reason, published?.version);
        return { proposal: proposalView(context, decided!, baseline?.profile), published: published ? versionView(published) : null };
      });
      return { proposal: projectedProposal(result.proposal, context.canViewProtectedIndicators),
        published: projectedVersion(result.published, context.canViewProtectedIndicators) };
    });
  }

  // Domain consumers pass a verified tenant and their authoritative transaction time or the already pinned version.
  async documentSnapshot(tx: Sql, tenantId: string, issuedAt: Date, pinnedVersion?: number) {
    const row = pinnedVersion === undefined ? await this.effectiveVersion(tx, tenantId, issuedAt) : await this.version({ tx, tenantId }, pinnedVersion);
    if (!row && pinnedVersion !== undefined) throw new NotFoundException();
    return row ? { version: row.version, effectiveAt: row.effective_at.toISOString(), profile: row.profile, taxFeaturesEnabled: false as const } : null;
  }

  private async effectiveVersion(tx: Sql, tenantId: string, issuedAt: Date) {
    return (await tx.query<Version>("SELECT * FROM business_profile_versions WHERE tenant_id=$1 AND effective_at<=$2 ORDER BY effective_at DESC LIMIT 1",
      [tenantId, issuedAt])).rows[0];
  }

  private async version({ tx, tenantId }: Pick<Context, "tx" | "tenantId">, version: number) {
    return (await tx.query<Version>("SELECT * FROM business_profile_versions WHERE tenant_id=$1 AND version=$2", [tenantId, version])).rows[0];
  }

  private async latest({ tx, tenantId }: Context) {
    return (await tx.query<Version>("SELECT * FROM business_profile_versions WHERE tenant_id=$1 ORDER BY version DESC LIMIT 1", [tenantId])).rows[0];
  }

  private async baseline(context: Context, expected: number | null) {
    const latest = await this.latest(context);
    if ((latest?.version ?? null) !== expected) throw conflict("VERSION_CONFLICT", "The profile changed. Reload and submit against the latest version.");
    return latest;
  }

  private async databaseTime({ tx }: Context) {
    return (await tx.query<{ now: Date }>("SELECT date_trunc('milliseconds',clock_timestamp()) AS now")).rows[0]!.now;
  }

  private cutover(requested: string | null, latest: Version | undefined, now: Date) {
    const effective = requested ? new Date(requested) : now;
    if (effective < now || latest && effective <= latest.effective_at) {
      throw conflict("EFFECTIVE_DATE_CONFLICT", "Choose an effective time after the current schedule.");
    }
    return effective;
  }

  private async publish(context: Context, proposal: Proposal, now: Date) {
    const latest = await this.baseline(context, proposal.baseline_version);
    const effective = this.cutover(proposal.requested_effective_at?.toISOString() ?? null, latest, now);
    const { rows: [record] } = await context.tx.query<Version>(
      `INSERT INTO business_profile_versions(tenant_id,version,proposal_id,baseline_version,effective_at,published_at,profile,tax_registration,
       bank_instructions,protected_key_id,requires_distinct_reviewer,maker_membership_id,maker_user_id,reviewer_membership_id,reviewer_user_id)
       SELECT tenant_id,$3,id,baseline_version,$4,$5,profile,tax_registration,bank_instructions,protected_key_id,requires_distinct_reviewer,
       maker_membership_id,maker_user_id,reviewer_membership_id,reviewer_user_id FROM business_profile_proposals WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [context.tenantId, proposal.id, (latest?.version ?? 0) + 1, effective, now]);
    return record!;
  }

  private protect(tenantId: string, field: ProtectedField, input: { mode: string; value?: object }, baseline: Buffer | null | undefined) {
    const purpose = `business-profile:${tenantId}:${field}`;
    if (input.mode === "KEEP") return { value: baseline ?? null, changed: false };
    if (input.mode === "CLEAR") return { value: null, changed: Boolean(baseline) };
    return { value: seal(this.secret, purpose, input.value), changed: true };
  }

  private encode(context: Context, collection: string, key: string) {
    const tag = mac(this.secret, context.tenantId, context.membershipId, context.revision, collection, key).toString("base64url");
    return `${tag}_${key}`;
  }

  private cursor(context: Context, collection: string, cursor?: string) {
    if (cursor === undefined) return null;
    const key = cursor.slice(44);
    const pattern = collection === "history" ? /^[1-9][0-9]{0,9}$/ : /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    if (!pattern.test(key) || !equal(Buffer.from(cursor), Buffer.from(this.encode(context, collection, key)))) invalid("cursor");
    return key;
  }

  private async command(context: Context, key: string, canonical: unknown[], execute: () => Promise<Command>) {
    const args = [context.tenantId, context.membershipId, key];
    const fingerprint = mac(this.secret, context.tenantId, context.membershipId, JSON.stringify(canonical));
    const { rows: [previous] } = await context.tx.query<{ fingerprint: Buffer; response: Command }>(
      "SELECT fingerprint,response FROM business_profile_commands WHERE tenant_id=$1 AND actor_membership_id=$2 AND idempotency_key=$3", args);
    if (previous) {
      if (!equal(previous.fingerprint, fingerprint)) throw conflict("IDEMPOTENCY_KEY_REUSE", "This key was already used for another request.");
      return previous.response;
    }
    const result = await execute();
    await context.tx.query(`INSERT INTO business_profile_commands(tenant_id,actor_membership_id,idempotency_key,actor_user_id,proposal_id,fingerprint,response)
      VALUES($1,$2,$3,$4,$5,$6,$7)`, [...args, context.userId, result.proposal.id, fingerprint, JSON.stringify(result)]);
    return result;
  }

  private async audit(context: Context, proposal: string, requestId: string, action: "SUBMITTED" | Exclude<ProposalStatus, "PENDING">,
    reason?: Decision["reason"], version?: number) {
    const sourceId = randomUUID();
    await context.tx.query(`INSERT INTO business_profile_audit(id,tenant_id,proposal_id,version,actor_membership_id,actor_user_id,action,reason,request_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [sourceId, context.tenantId, proposal, version ?? null, context.membershipId,
      context.userId, action, reason ?? null, requestId]);
    await this.auditHistory?.append(context.tx, { tenantId: context.tenantId, branchId: null, action: `PROFILE_${action}`,
      actor: { kind: "MEMBER", memberId: context.membershipId, userId: context.userId }, resourceId: proposal, sourceId,
      sourceVersion: version ?? 1, requestId, reason: "PROFILE_DECISION",
      changes: [...delta("status", action === "SUBMITTED" ? null : "PENDING", action === "SUBMITTED" ? "PENDING" : action),
        ...delta("version", null, version ?? null)] });
  }

  private async run<T>(scope: Scope, write: boolean, operation: (context: Context) => Promise<T>) {
    const observation = apiTelemetry.begin(write ? "profile.write" : "profile.read");
    try {
      if (!await this.identity.limit(`profile:${write}:${scope.tenantId}:${scope.principal.id}`, write ? 30 : 120, 60)) {
        throw new HttpException("Too many requests", 429);
      }
      const result = await observation.run(() => this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout='2000ms'");
        await tx.query("SET LOCAL lock_timeout='1200ms'");
        const live = await this.workspaces.lockAuthority(tx, scope.principal);
        if (!live?.membershipId) throw new ForbiddenException();
        if (live.revision !== scope.revision || live.tenantId !== scope.tenantId || live.membershipId !== scope.membershipId) {
          throw conflict("VERSION_CONFLICT", "The workspace or its permissions changed.");
        }
        const policy = await this.policy(tx, live.tenantId, live.membershipId);
        if (policy?.capabilities.read !== true) throw new ForbiddenException();
        const { principal } = live;
        const elevated = principal.kind === "human" && (await this.identity.lockVerifiedSession(tx, principal.id, principal.identityRef))?.elevated === true;
        const { capabilities: caps } = policy;
        return operation({ tx, tenantId: live.tenantId, membershipId: live.membershipId, userId: principal.id, revision: live.revision,
          countries: policy.countryCodes, canPropose: elevated && caps.propose === true, canSubmitProtected: elevated && caps.propose === true && caps.submitProtected === true,
          canReview: elevated && caps.review === true, canReviewProtected: elevated && caps.review === true && caps.reviewProtected === true,
          canViewProtectedIndicators: elevated && caps.viewProtectedIndicators === true });
      }));
      observation.end("ok");
      return result;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (typeof code === "string" && (code.startsWith("08") || unavailableCodes.has(code))) {
        observation.end("error", 503);
        throw new ServiceUnavailableException();
      }
      const status = error instanceof HttpException ? error.getStatus() : 500;
      observation.end(status < 500 ? "denied" : "error", status);
      throw error;
    }
  }
}
