import { ConflictException, ForbiddenException, HttpException, ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import type { AuditCapture } from "../audit-history/capture.js";
import type { BranchSettingsService } from "../branch-settings/service.js";
import type { BusinessProfileService } from "../business-profile/service.js";
import { requireMatchingFingerprint } from "../http/contract.js";
import { apiTelemetry } from "../observability.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { stepRules, steps } from "./input.js";
import type { Draft, Step, StepWrite } from "./input.js";

type Scope = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type State = "NOT_STARTED" | "IN_PROGRESS" | "READY_FOR_REVIEW" | "ACTIVE";
type Result = "PASS" | "MISSING" | "REJECTED" | "UNAVAILABLE";
type Evidence = { state: Exclude<Result, "PASS"> } | { state: "PASS"; version: string };
type Downstream = Exclude<Step, "OWNER_BUSINESS" | "LEGAL_ADDRESS" | "BRANCH_LOCATIONS">;
export type OnboardingFixturePolicy = {
  entitled: (tenantId: string) => boolean;
  evidence: (tx: Sql, owner: Readonly<Owner>, step: Downstream, draft: Readonly<Draft>) => Promise<Evidence>;
};
type Profile = Awaited<ReturnType<BusinessProfileService["documentSnapshot"]>>;
type Contact = Awaited<ReturnType<OwnerIdentity["onboardingContact"]>>;
type Flow = { status: State; revision: string; evidence_version: string | null; reviewed_at: Date | null;
  activated_at: Date | null; updated_at: Date; actor_membership_id: string };
type SavedStep = { step_key: Step; revision: string; draft: Draft; skipped: string[]; updated_at: Date; actor_membership_id: string };
type Context = { tx: Sql; owner: Owner; flow: Flow | undefined; saved: Map<Step, SavedStep>; now: Date };
type Check = { step: Step; code: string; required: boolean; state: Result | "SKIPPED"; settingsPath: string | null };
type Assessment = { contact: Contact; checks: Check[]; digest: string | null };
type Write = { revision: number; key: string; requestId: string };
type Command = { kind: "save"; step: Step; input: StepWrite } | { kind: "validate" } | { kind: "activate"; evidenceVersion: string };

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const conflict = (code: string, message: string) => new ConflictException({ code, message });
const revisionConflict = () => conflict("VERSION_CONFLICT", "The onboarding draft changed. Reload the latest version.");
const profilePath = "/workspaces/profile";
const branchPath = "/workspaces/branches";
const unavailable = { state: "UNAVAILABLE" } as const;
const missing = { state: "MISSING" } as const;
const rejected = { state: "REJECTED" } as const;
const pass = (version: unknown): Evidence => ({ state: "PASS", version: hash(version) });
const policyRevision = "m0206-synthetic-1";
const version = (flow?: Flow) => Number(flow?.revision ?? 0);
const string = (value: Draft[string] | undefined) => typeof value === "string" ? value : undefined;
const iso = (date?: Date | null) => date?.toISOString() ?? null;

export class OnboardingService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly policy: OnboardingFixturePolicy, private readonly branches?: BranchSettingsService,
    private readonly profile?: BusinessProfileService, private readonly auditHistory?: AuditCapture) {}

  get(scope: Scope) {
    return this.run(scope, "read", async context => this.progress(context, await this.assess(context)));
  }

  save(scope: Scope, write: Write, step: Step, input: StepWrite) {
    return this.change(scope, write, { kind: "save", step, input }, async context => {
      const { tx, owner, now } = context;
      const current = context.saved.get(step);
      const draft = input.action === "SAVE" ? input.draft : current?.draft ?? {};
      await this.verifyReferences(context, step, draft);
      const skipped = new Set(current?.skipped);
      if (input.action === "SKIP_OPTIONAL") {
        if (input.task === "CATALOG_IMPORT" && (!draft.firstSkuId
            || (await this.policy.evidence(tx, owner, "DATA_IMPORT", draft)).state !== "PASS")) {
          throw conflict("ONBOARDING_NOT_READY", "Verify a first SKU before skipping catalog import.");
        }
        skipped.add(input.task);
      }
      if (input.action === "SAVE" && current?.draft.firstSkuId !== draft.firstSkuId) skipped.delete("CATALOG_IMPORT");
      await this.setFlow(context, "IN_PROGRESS", null);
      const { rows: [saved] } = await tx.query<SavedStep>(
        "INSERT INTO onboarding_steps(tenant_id,step_key,draft,skipped,actor_membership_id,actor_user_id,updated_at)"
        + " VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,step_key) DO UPDATE SET"
        + " draft=EXCLUDED.draft,skipped=EXCLUDED.skipped,revision=onboarding_steps.revision+1,"
        + " actor_membership_id=EXCLUDED.actor_membership_id,actor_user_id=EXCLUDED.actor_user_id,updated_at=EXCLUDED.updated_at RETURNING *",
        [owner.tenantId, step, JSON.stringify(draft), [...skipped], owner.membershipId, owner.userId, now]);
      context.saved.set(step, saved!);
    }, (context, assessment) => this.progress(context, assessment));
  }

  validate(scope: Scope, write: Write) {
    return this.change(scope, write, { kind: "validate" }, async context => {
      const assessment = await this.assess(context);
      await this.setFlow(context, assessment.digest ? "READY_FOR_REVIEW" : "IN_PROGRESS", assessment.digest);
      return assessment;
    }, (context, assessment) => {
      const { status, revision, checks, reviewedAt, evidenceVersion } = this.progress(context, assessment);
      return { status, revision, checks, reviewedAt, evidenceVersion };
    });
  }

  activate(scope: Scope, write: Write, evidenceVersion: string) {
    return this.change(scope, write, { kind: "activate", evidenceVersion }, async context => {
      const { tx, owner, flow, now } = context;
      if (!flow || flow.status !== "READY_FOR_REVIEW" || flow.evidence_version !== evidenceVersion) {
        throw conflict("ONBOARDING_NOT_READY", "Validate readiness before activating this workspace.");
      }
      const assessment = await this.assess(context);
      if (assessment.digest !== evidenceVersion) throw conflict("ONBOARDING_EVIDENCE_CHANGED", "Readiness changed. Review it again.");
      await this.workspaces.activateOnboarding(tx, owner, now);
      await this.setFlow(context, "ACTIVE", evidenceVersion);
      await tx.query("INSERT INTO onboarding_activation_audit"
        + "(tenant_id,actor_membership_id,actor_user_id,flow_revision,evidence_version,request_id,occurred_at)"
        + " VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [owner.tenantId, owner.membershipId, owner.userId, version(context.flow), evidenceVersion, write.requestId, now]);
      await this.auditHistory?.append(tx, { tenantId: owner.tenantId, branchId: null, action: "WORKSPACE_ACTIVATED",
        actor: { kind: "MEMBER", memberId: owner.membershipId, userId: owner.userId }, resourceId: owner.tenantId,
        sourceVersion: version(context.flow), requestId: write.requestId, reason: "WORKSPACE_ACTIVATED",
        changes: [{ field: "status", before: "DRAFT", after: "ACTIVE" }] });
      return assessment;
    }, context => ({
      status: "ACTIVE" as const, tenantStatus: "ACTIVE" as const, revision: version(context.flow),
      activatedAt: context.flow!.activated_at!.toISOString(),
    }));
  }

  private change<T>(scope: Scope, write: Write, command: Command, apply: (context: Context) => Promise<Assessment | void>,
    respond: (context: Context, assessment: Assessment) => T) {
    return this.run(scope, command.kind, async context => {
      const { tx, owner, flow } = context;
      if (command.kind === "activate" && !owner.elevated) {
        throw new ForbiddenException({ code: "ONBOARDING_STEP_UP_REQUIRED", message: "Verify with your passkey before activating." });
      }
      const fingerprint = hash([write.revision, command]);
      const commandKey = [owner.tenantId, owner.membershipId, write.key];
      const { rows: [past] } = await tx.query<{ fingerprint: string }>(
        "SELECT fingerprint FROM onboarding_commands WHERE tenant_id=$1 AND actor_membership_id=$2 AND idempotency_key=$3",
        commandKey);
      if (past) {
        requireMatchingFingerprint(past.fingerprint, fingerprint);
        return respond(context, await this.assess(context));
      }
      if (owner.tenantStatus !== "DRAFT" || flow?.status === "ACTIVE") {
        throw conflict("ONBOARDING_ALREADY_ACTIVE", "This workspace already has active operating status.");
      }
      if (write.revision !== version(flow) || write.revision >= Number.MAX_SAFE_INTEGER) throw revisionConflict();
      const assessment = await apply(context) ?? await this.assess(context);
      await tx.query("INSERT INTO onboarding_commands(tenant_id,actor_membership_id,idempotency_key,actor_user_id,fingerprint)"
        + " VALUES ($1,$2,$3,$4,$5)", [...commandKey, owner.userId, fingerprint]);
      return respond(context, assessment);
    });
  }

  private async setFlow(context: Context, status: Exclude<State, "NOT_STARTED">, evidence: string | null) {
    const { tx, owner, now, flow } = context;
    const { rows: [saved] } = await tx.query<Flow>(
      "INSERT INTO onboarding_flows(tenant_id,status,policy_revision,evidence_version,reviewed_at,activated_at,"
      + "actor_membership_id,actor_user_id,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"
      + " ON CONFLICT(tenant_id) DO UPDATE SET status=EXCLUDED.status,revision=onboarding_flows.revision+1,"
      + " policy_revision=EXCLUDED.policy_revision,evidence_version=EXCLUDED.evidence_version,reviewed_at=EXCLUDED.reviewed_at,"
      + " activated_at=EXCLUDED.activated_at,actor_membership_id=EXCLUDED.actor_membership_id,"
      + " actor_user_id=EXCLUDED.actor_user_id,updated_at=EXCLUDED.updated_at RETURNING *",
      [owner.tenantId, status, policyRevision, evidence, status === "ACTIVE" ? flow!.reviewed_at : evidence ? now : null,
        status === "ACTIVE" ? now : null, owner.membershipId, owner.userId, now]);
    context.flow = saved;
  }

  private async assess(context: Context): Promise<Assessment> {
    const { tx, owner, flow, saved, now } = context;
    const contact = await this.identity.onboardingContact(tx, owner.userId);
    if (flow?.status === "ACTIVE") {
      // Reports for an activated flow describe the accepted snapshot, independent of later settings edits.
      return { contact, digest: flow.evidence_version, checks: this.checks(saved, steps.map(() => pass(null))) };
    }
    const profile = await this.profile?.documentSnapshot(tx, owner.tenantId, now);
    const evidence: Evidence[] = [];
    for (const step of steps) {
      evidence.push(step === "GO_LIVE_CHECK" && evidence.some(item => item.state !== "PASS")
        ? missing : await this.stepEvidence(context, step, saved.get(step)?.draft ?? {}, contact, profile));
    }
    const checks = this.checks(saved, evidence);
    const ready = evidence.every(item => item.state === "PASS");
    return { contact, checks, digest: ready ? hash([policyRevision, owner.tenantId, owner.membershipId, owner.workspaceRevision,
      evidence, steps.map(step => Number(saved.get(step)?.revision ?? 0))]) : null };
  }

  private async stepEvidence({ tx, owner }: Context, step: Step, draft: Draft, contact: Contact, profile?: Profile): Promise<Evidence> {
    switch (step) {
      case "OWNER_BUSINESS":
        return contact && draft.tradeName && draft.businessType ? pass(contact.version) : missing;
      case "LEGAL_ADDRESS":
        if (!this.profile) return unavailable;
        if (!profile || !draft.profileVersion || !profile.profile.legalName || !profile.profile.timeZone
            || !profile.profile.billingAddress) return missing;
        return draft.profileVersion === profile.version ? pass(profile.version) : rejected;
      case "BRANCH_LOCATIONS": {
        if (!this.branches) return unavailable;
        const branchId = string(draft.branchReference), primary = string(draft.primaryStockLocationId), origin = string(draft.fulfilmentOriginId);
        if (!branchId || !primary || !origin) return missing;
        const { branch, locations } = await this.branches.onboardingReferences(tx, owner.tenantId, branchId, [primary, origin]);
        return branch?.status === "ACTIVE" && branch.primary_location_id === primary && branch.fulfillment_origin_id === origin
          && locations.length === new Set([primary, origin]).size
          ? pass([branch.version, locations.map(item => [item.id, item.version])]) : rejected;
      }
      case "PRICE_TAX_INVOICE":
        if (!draft.pricingPolicyVersion || !draft.profileVersion || !draft.invoicePolicyVersion || !profile) return missing;
        if (draft.profileVersion !== profile.version) return rejected;
        break;
      case "CATALOG_POLICIES": if (!draft.catalogPolicyVersion) return missing; break;
      case "DATA_IMPORT": if (!draft.firstSkuId && !draft.committedImportId) return missing; break;
      case "PAYMENT_COLLECTIONS": if (!draft.collectionPolicyVersion) return missing; break;
      case "FULFILMENT_RETURNS": {
        const dispatch = string(draft.dispatchLocationId);
        if (!draft.fulfilmentMode || !dispatch || !draft.returnsPolicyVersion) return missing;
        if (!this.branches) return unavailable;
        const { locations: [location] } = await this.branches.onboardingReferences(tx, owner.tenantId, undefined, [dispatch]);
        if (!location?.active) return rejected;
        const result = await this.policy.evidence(tx, owner, step, draft);
        return result.state === "PASS" ? pass([result.version, location.id, location.version]) : result;
      }
      case "TEAM_CHANNELS": if (!draft.manualSales && !draft.pos) return missing; break;
      case "GO_LIVE_CHECK": break;
    }
    return this.policy.evidence(tx, owner, step, draft);
  }

  private checks(saved: Context["saved"], evidence: Evidence[]): Check[] {
    return steps.flatMap((step, index) => {
      const settingsPath = step === "LEGAL_ADDRESS" || step === "PRICE_TAX_INVOICE" ? profilePath
        : step === "BRANCH_LOCATIONS" || step === "FULFILMENT_RETURNS" ? branchPath : null;
      return [{ step, code: step, required: true, state: evidence[index]!.state, settingsPath },
        ...(saved.get(step)?.skipped ?? []).map(task => ({
          step, code: task, required: false, state: "SKIPPED" as const, settingsPath: null,
        }))];
    });
  }

  private progress({ owner, flow, saved }: Context, assessment: Assessment) {
    const { contact, checks, digest } = assessment;
    const currentReview = flow?.evidence_version != null && flow.evidence_version === digest;
    const state = flow?.status ?? "NOT_STARTED";
    const status = state === "READY_FOR_REVIEW" && !currentReview ? "IN_PROGRESS" : state;
    return {
      status, revision: version(flow), tenantStatus: status === "ACTIVE" ? "ACTIVE" as const : owner.tenantStatus,
      ownerContact: contact?.masked ?? null, updatedAt: iso(flow?.updated_at), updatedBy: flow?.actor_membership_id ?? null,
      reviewedAt: currentReview ? iso(flow?.reviewed_at) : null, activatedAt: iso(flow?.activated_at),
      evidenceVersion: currentReview ? digest : null, checks,
      steps: steps.map(key => {
        const step = saved.get(key);
        const required = checks.find(check => check.step === key && check.required)!;
        const stepStatus = required.state === "PASS" ? "COMPLETE" : !step ? "NOT_STARTED"
          : required.state === "MISSING" ? "IN_PROGRESS" : "BLOCKED";
        return { key, status: stepStatus, revision: Number(step?.revision ?? 0), draft: step?.draft ?? {},
          updatedAt: iso(step?.updated_at), updatedBy: step?.actor_membership_id ?? null,
          optionalTasks: stepRules[key].optional.map(task => ({ key: task, skipped: step?.skipped.includes(task) ?? false })) };
      }),
    };
  }

  private async verifyReferences({ tx, owner }: Context, step: Step, draft: Draft) {
    if (step !== "BRANCH_LOCATIONS" && step !== "FULFILMENT_RETURNS") return;
    const branchId = string(draft.branchReference);
    const locationIds = [...new Set([draft.primaryStockLocationId, draft.fulfilmentOriginId, draft.dispatchLocationId]
      .filter((id): id is string => typeof id === "string"))];
    if (!branchId && !locationIds.length) return;
    if (!this.branches) throw new ServiceUnavailableException();
    const { branch, locations } = await this.branches.onboardingReferences(tx, owner.tenantId, branchId, locationIds);
    if ((branchId && !branch) || locationIds.length !== locations.length
        || (branch && locations.some(location => location.branch_id !== branch.id))) throw new ForbiddenException();
  }

  private async run<T>(scope: Scope, command: "read" | Command["kind"], action: (context: Context) => Promise<T>) {
    if (!this.policy.entitled(scope.tenantId)) throw new ForbiddenException();
    if (!await this.identity.limit("onboarding:" + scope.tenantId + ":" + scope.principal.id, 120, 60)) {
      throw new HttpException("Too many requests", 429);
    }
    const observation = apiTelemetry.begin(`onboarding.${command}`);
    try {
      const result = await observation.run(() => this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout = '2000ms'");
        await tx.query("SET LOCAL lock_timeout = '1200ms'");
        const owner = await this.workspaces.lockOnboarding(tx, scope);
        if (!this.policy.entitled(owner.tenantId)) throw new ForbiddenException();
        const { rows: [flow] } = await tx.query<Flow>("SELECT * FROM onboarding_flows WHERE tenant_id=$1", [owner.tenantId]);
        const { rows } = await tx.query<SavedStep>("SELECT * FROM onboarding_steps WHERE tenant_id=$1", [owner.tenantId]);
        return action({ tx, owner, flow, saved: new Map(rows.map(row => [row.step_key, row])), now: this.identity.now() });
      }));
      observation.end("ok");
      return result;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (typeof code === "string" && (/^08/.test(code)
          || ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "40P01", "40001"].includes(code))) {
        observation.end("error", 503);
        throw new ServiceUnavailableException();
      }
      const status = error instanceof HttpException ? error.getStatus() : 500;
      observation.end(status < 500 ? "denied" : "error", status);
      throw error;
    }
  }
}
