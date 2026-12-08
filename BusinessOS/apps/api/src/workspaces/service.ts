import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { Authority, HttpAuthority, Principal, RequestContext } from "@businessos/execution-context";
import { activeTraceParent } from "@businessos/telemetry";
import { apiTelemetry } from "../observability.js";
import { requireCurrentVersion } from "../http/contract.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";

type WorkspaceActor = { userId: string; sessionId: string };
type MembershipKind = "OWNER" | "MEMBER";
type MembershipStatus = "ACTIVE" | "SUSPENDED";
type TenantStatus = "DRAFT" | "ACTIVE" | "SUSPENDED";
type WorkspaceRow = {
  tenant_id: string;
  membership_id: string;
  display_name: string;
  tenant_status: TenantStatus;
  membership_status: MembershipStatus;
  kind: MembershipKind;
  tenant_version: string;
  membership_version: string;
};
type ContextRow = { context_version: string; tenant_id: string; membership_id: string };
type ActiveWorkspace = WorkspaceRow & Pick<ContextRow, "context_version"> & { elevated: boolean };
type Creation = {
  tenant: { id: string; displayName: string; status: "DRAFT" };
  membership: { id: string; tenantId: string; kind: "OWNER"; status: "ACTIVE" };
};

export const workspaceRead = { resource: "workspace", action: "read", ownership: "tenant" } as const;
const fields = "t.id AS tenant_id,m.id AS membership_id,t.display_name,t.status AS tenant_status,"
  + "m.status AS membership_status,m.kind,t.version AS tenant_version,m.version AS membership_version";
const joins = "tenant_memberships m JOIN tenants t ON t.id=m.tenant_id";
const first = <T>(result: { rows: T[] }) => result.rows[0];
const available = (workspace: WorkspaceRow) => workspace.membership_status === "ACTIVE" && workspace.tenant_status !== "SUSPENDED";
const contextVersion = (row?: Pick<ContextRow, "context_version">) => Number(row?.context_version ?? 1);
const revision = (row: ActiveWorkspace) => [row.context_version, row.tenant_version, row.membership_version].join(".");
const selection = (row: ContextRow) => ({
  tenantId: row.tenant_id, membershipId: row.membership_id, contextVersion: contextVersion(row),
});
const selectionConflict = () => new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });

export class WorkspaceService {
  constructor(private readonly identity: OwnerIdentity) {}

  private get db() { return this.identity.db; }

  async create(actor: WorkspaceActor, displayName: string, key: string) {
    if (this.identity.stageGoogleOnly) throw new ForbiddenException();
    if (!await this.identity.limit("workspace-create:" + actor.userId, 30, 60)) {
      throw new HttpException("Too many requests", 429);
    }
    const { response, created } = await this.run("workspace.create", async (tx) => {
      await this.writeBudget(tx);
      await this.lockActor(tx, actor, true);
      const fingerprint = createHash("sha256").update(JSON.stringify({ displayName })).digest();
      const previous = first(await tx.query<{ tenant_id: string; membership_id: string; fingerprint: Buffer; response: Creation }>(
        "SELECT tenant_id,membership_id,fingerprint,response FROM tenant_creation_requests WHERE user_id=$1 AND idempotency_key=$2",
        [actor.userId, key],
      ));
      if (previous) {
        const workspace = await this.membership(tx, actor, previous.tenant_id, previous.membership_id, true);
        if (!workspace || !available(workspace)) throw new ForbiddenException();
        if (!previous.fingerprint.equals(fingerprint)) {
          throw new ConflictException({ code: "IDEMPOTENCY_KEY_REUSE", message: "The key was used for a different workspace name." });
        }
        return { response: previous.response, created: false };
      }
      const tenantId = randomUUID(), membershipId = randomUUID();
      const response: Creation = {
        tenant: { id: tenantId, displayName, status: "DRAFT" },
        membership: { id: membershipId, tenantId, kind: "OWNER", status: "ACTIVE" },
      };
      await tx.query("INSERT INTO tenants(id,display_name) VALUES ($1,$2)", [tenantId, displayName]);
      await tx.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at) VALUES ($1,$2,$3,'OWNER',$4)",
        [membershipId, tenantId, actor.userId, this.identity.now()]);
      await tx.query("INSERT INTO tenant_creation_requests(user_id,idempotency_key,tenant_id,membership_id,fingerprint,response)"
        + " VALUES ($1,$2,$3,$4,$5,$6)", [actor.userId, key, tenantId, membershipId, fingerprint, JSON.stringify(response)]);
      await this.audit(tx, actor, tenantId, membershipId, "DRAFT_CREATED");
      return { response, created: true };
    });
    if (created) apiTelemetry.signal("workspace.draft_created", "ok");
    return response;
  }

  async list(actor: WorkspaceActor, limit: number, cursor: string | undefined) {
    return this.run("workspace.list", async (tx) => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await tx.query("SET LOCAL statement_timeout = '2000ms'");
      await this.requireActor(tx, actor);
      const access = await this.stageBounds(tx, actor.userId);
      if (cursor && !first(await tx.query("SELECT 1 FROM tenant_memberships WHERE id=$1 AND user_id=$2"
        + " AND ($3::uuid[] IS NULL OR (tenant_id=ANY($3) AND kind=$4))", [cursor, actor.userId, access?.tenants ?? null, access?.kind ?? null]))) {
        throw new BadRequestException({ code: "INVALID_CURSOR", message: "The membership cursor is invalid." });
      }
      const { rows } = await tx.query<WorkspaceRow>(
        "SELECT " + fields + " FROM " + joins + " WHERE m.user_id=$1 AND ($2::uuid IS NULL OR m.id>$2)"
        + " AND ($4::uuid[] IS NULL OR (m.tenant_id=ANY($4) AND m.kind=$5)) ORDER BY m.id LIMIT $3",
        [actor.userId, cursor ?? null, limit + 1, access?.tenants ?? null, access?.kind ?? null],
      );
      const context = await this.context(tx, actor);
      const active = context && await this.membership(tx, actor, context.tenant_id, context.membership_id);
      const page = rows.slice(0, limit);
      return {
        items: page.map(row => ({
          membershipId: row.membership_id, tenantId: row.tenant_id, displayName: row.display_name,
          membershipStatus: row.membership_status, tenantStatus: row.tenant_status, kind: row.kind, canSwitch: available(row),
        })),
        nextMembershipId: rows.length > limit ? page.at(-1)!.membership_id : null,
        activeContext: context && active && available(active) ? selection(context) : null,
        contextVersion: contextVersion(context),
      };
    });
  }

  async select(actor: WorkspaceActor, membershipId: string, expected: string | undefined) {
    return this.run("workspace.select", async (tx) => {
      await this.writeBudget(tx);
      await this.lockActor(tx, actor);
      const current = await this.context(tx, actor, true);
      const version = contextVersion(current);
      requireCurrentVersion(expected, version);
      const target = first(await tx.query<{ tenant_id: string }>(
        "SELECT tenant_id FROM tenant_memberships WHERE id=$1 AND user_id=$2", [membershipId, actor.userId],
      ));
      if (!target) throw new ForbiddenException();
      const row = await this.membership(tx, actor, target.tenant_id, membershipId, true);
      if (!row || !available(row)) throw new ForbiddenException();
      if (current?.membership_id === membershipId) return selection(current);
      if (version >= Number.MAX_SAFE_INTEGER) throw selectionConflict();
      const next = first(await tx.query<ContextRow>(
        "INSERT INTO session_workspace_contexts(session_id,user_id,tenant_id,membership_id,context_version,selected_at)"
        + " VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (session_id) DO UPDATE SET tenant_id=EXCLUDED.tenant_id,"
        + " membership_id=EXCLUDED.membership_id,context_version=EXCLUDED.context_version,selected_at=EXCLUDED.selected_at"
        + " RETURNING context_version,tenant_id,membership_id",
        [actor.sessionId, actor.userId, row.tenant_id, membershipId, version + 1, this.identity.now()],
      ))!;
      await this.audit(tx, actor, row.tenant_id, membershipId, "WORKSPACE_SELECTED");
      return selection(next);
    });
  }

  async current(actor: WorkspaceActor, expected: number, issued: { tenantId: string; membershipId?: string; revision: string }) {
    const row = await this.readActive(actor);
    if (!row || !available(row)) throw new ForbiddenException();
    if (contextVersion(row) !== expected || row.tenant_id !== issued.tenantId
        || row.membership_id !== issued.membershipId || revision(row) !== issued.revision) throw selectionConflict();
    return {
      tenant: { id: row.tenant_id, displayName: row.display_name, status: row.tenant_status },
      membership: { id: row.membership_id, tenantId: row.tenant_id, kind: row.kind, status: row.membership_status },
      contextVersion: contextVersion(row),
    };
  }

  readonly resolve: HttpAuthority = async (principal) => {
    if (principal.kind !== "human") return;
    const row = await this.readActive({ userId: principal.id, sessionId: principal.identityRef });
    if (row && available(row)) return this.authority(principal, row);
  };

  async lockAuthority(tx: Sql, principal: Principal) {
    if (principal.kind !== "human") return;
    const actor = { userId: principal.id, sessionId: principal.identityRef };
    const session = await this.identity.lockVerifiedSession(tx, actor.userId, actor.sessionId);
    if (!session) return;
    const context = await this.context(tx, actor, true);
    if (!context) return;
    const row = await this.membership(tx, actor, context.tenant_id, context.membership_id, true);
    if (row && available(row)) {
      return this.authority(principal, { ...row, context_version: context.context_version, elevated: session.elevated });
    }
  }

  async lockOnboarding(tx: Sql, issued: RequestContext["auth"]) {
    const { principal, tenantId, membershipId } = issued;
    if (principal.kind !== "human" || !membershipId) throw new ForbiddenException();
    const authority = await this.lockAuthority(tx, principal);
    if (!authority || authority.revision !== issued.revision || authority.tenantId !== tenantId
        || authority.membershipId !== membershipId) throw selectionConflict();
    const workspace = first(await tx.query<{ status: "DRAFT" | "ACTIVE" }>(
      "SELECT t.status FROM tenants t JOIN tenant_memberships m ON m.tenant_id=t.id"
      + " WHERE t.id=$1 AND m.id=$2 AND m.kind='OWNER' AND m.verified_at IS NOT NULL", [tenantId, membershipId]));
    if (!workspace) throw new ForbiddenException();
    return {
      tenantId, membershipId, userId: principal.id, tenantStatus: workspace.status,
      workspaceRevision: authority.revision.split(".").slice(1).join("."),
      elevated: authority.grants.some(grant => grant.action === "setup" && grant.resource === "workspace"),
    };
  }

  async lockStaffInviteTenant(tx: Sql, tenantId: string) {
    const { rows } = await tx.query("SELECT id FROM tenants WHERE id=$1 AND status<>'SUSPENDED' FOR UPDATE", [tenantId]);
    return rows.length === 1;
  }

  async activeStaffInviter(tx: Sql, tenantId: string, membershipId: string, userId: string) {
    const { rows } = await tx.query("SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m.user_id"
      + " WHERE m.tenant_id=$1 AND m.id=$2 AND m.user_id=$3 AND m.kind='OWNER' AND m.status='ACTIVE' AND u.status='ACTIVE' FOR SHARE OF m",
    [tenantId, membershipId, userId]);
    return rows.length === 1;
  }

  async addInvitedMember(tx: Sql, tenantId: string, userId: string) {
    const id = randomUUID();
    const { rows } = await tx.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at)"
      + " VALUES($1,$2,$3,'MEMBER',clock_timestamp()) ON CONFLICT (tenant_id,user_id) DO NOTHING RETURNING id", [id, tenantId, userId]);
    return rows.length ? id : undefined;
  }

  async activeInvitedMember(tx: Sql, tenantId: string, memberId: string | null, userId: string) {
    const { rows } = await tx.query("SELECT id FROM tenant_memberships WHERE tenant_id=$1 AND id=$2 AND user_id=$3"
      + " AND kind='MEMBER' AND status='ACTIVE' FOR SHARE", [tenantId, memberId, userId]);
    return rows.length === 1;
  }

  async suspendInvitedMember(tx: Sql, tenantId: string, memberId: string) {
    const { rows } = await tx.query("UPDATE tenant_memberships SET status='SUSPENDED',version=version+1"
      + " WHERE tenant_id=$1 AND id=$2 AND kind='MEMBER' RETURNING id", [tenantId, memberId]);
    if (!rows.length) throw new ForbiddenException();
  }

  async activateOnboarding(tx: Sql, scope: Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>, at: Date) {
    if (!scope.elevated || scope.tenantStatus !== "DRAFT") throw new ForbiddenException();
    const result = await tx.query(
      "UPDATE tenants SET status='ACTIVE',version=version+1,updated_at=$2 WHERE id=$1 AND status='DRAFT' RETURNING id",
      [scope.tenantId, at]);
    if (!result.rows.length) throw selectionConflict();
  }

  async activeMemberships(userId: string) {
    const access = await this.identity.stageRolePilot?.access(this.db, userId);
    if (this.identity.stageGoogleOnly && !access) return [];
    const { rows } = await this.db.query<{ id: string; tenantId: string }>(
      'SELECT m.id,m.tenant_id AS "tenantId" FROM ' + joins
      + " WHERE m.user_id=$1 AND m.status='ACTIVE' AND t.status<>'SUSPENDED'"
      + " AND ($2::uuid[] IS NULL OR (m.tenant_id=ANY($2) AND m.kind=$3)) ORDER BY m.id", [userId, access?.tenants ?? null, access?.kind ?? null],
    );
    return rows;
  }

  private authority(principal: Principal, row: ActiveWorkspace): Authority {
    const grants: Authority["grants"] = row.kind === "OWNER" && row.elevated
      ? [{ resource: "workspace", action: "read", scope: "TENANT" }, { resource: "workspace", action: "setup", scope: "TENANT" }]
      : [{ resource: "workspace", action: "read", scope: "TENANT" }];
    return {
      principal, active: true, tenantId: row.tenant_id, membershipId: row.membership_id,
      revision: revision(row), grants,
    };
  }

  private async readActive(actor: WorkspaceActor): Promise<ActiveWorkspace | undefined> {
    return this.run("workspace.authority", async (tx) => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await tx.query("SET LOCAL statement_timeout = '2000ms'");
      const session = await this.identity.active(actor.sessionId, tx);
      if (session?.user_id !== actor.userId) return;
      const context = await this.context(tx, actor);
      if (!context) return;
      const row = await this.membership(tx, actor, context.tenant_id, context.membership_id);
      if (row) return { ...row, context_version: context.context_version, elevated: this.identity.elevated(session) };
    });
  }

  private async context(tx: Sql, actor: WorkspaceActor, lock = false) {
    return first(await tx.query<ContextRow>(
      "SELECT context_version,tenant_id,membership_id FROM session_workspace_contexts WHERE session_id=$1 AND user_id=$2"
      + (lock ? " FOR UPDATE" : ""), [actor.sessionId, actor.userId],
    ));
  }

  private async membership(tx: Sql, actor: WorkspaceActor, tenantId: string, membershipId: string, lock = false) {
    const access = await this.stageBounds(tx, actor.userId);
    if (access && !access.tenants.includes(tenantId)) return;
    if (lock) await tx.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE", [tenantId]);
    return first(await tx.query<WorkspaceRow>(
      "SELECT " + fields + " FROM " + joins + " WHERE m.id=$1 AND m.user_id=$2 AND t.id=$3"
      + " AND ($4::text IS NULL OR m.kind=$4)" + (lock ? " FOR UPDATE OF m" : ""), [membershipId, actor.userId, tenantId, access?.kind ?? null],
    ));
  }

  private async stageBounds(tx: Sql, userId: string) {
    if (!this.identity.stageGoogleOnly) return;
    const access = await this.identity.stageRolePilot?.access(tx, userId);
    if (!access) throw new ForbiddenException();
    return access;
  }

  private async requireActor(tx: Sql, actor: WorkspaceActor) {
    const session = await this.identity.active(actor.sessionId, tx);
    if (session?.user_id !== actor.userId) throw new UnauthorizedException();
  }

  private async lockActor(tx: Sql, actor: WorkspaceActor, elevated = false) {
    const session = await this.identity.lockVerifiedSession(tx, actor.userId, actor.sessionId);
    if (!session) throw new UnauthorizedException();
    if (elevated && !session.elevated) throw new ForbiddenException();
  }

  private async writeBudget(tx: Sql) {
    await tx.query("SET LOCAL statement_timeout = '2000ms'");
    await tx.query("SET LOCAL lock_timeout = '1200ms'");
  }

  private async run<T>(operation: "workspace.create" | "workspace.list" | "workspace.select" | "workspace.authority",
    action: (tx: Sql) => Promise<T>): Promise<T> {
    const observation = apiTelemetry.begin(operation);
    try {
      const result = await observation.run(() => this.db.transaction(action));
      observation.end(result === undefined ? "denied" : "ok");
      return result;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (typeof code === "string" && (/^08/.test(code)
          || ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "57P02", "57P03", "40P01", "40001"].includes(code))) {
        observation.end("error", 503);
        throw new ServiceUnavailableException();
      }
      const status = error instanceof HttpException ? error.getStatus() : 500;
      observation.end(status < 500 ? "denied" : "error", status);
      throw error;
    }
  }

  private async audit(tx: Sql, actor: WorkspaceActor, tenantId: string, membershipId: string,
    event: "DRAFT_CREATED" | "WORKSPACE_SELECTED") {
    const trace = activeTraceParent()?.slice(3, 35);
    const correlation = trace ? [trace.slice(0, 8), trace.slice(8, 12), trace.slice(12, 16),
      trace.slice(16, 20), trace.slice(20)].join("-") : randomUUID();
    await tx.query(
      "INSERT INTO workspace_access_audit(id,user_id,session_id,tenant_id,membership_id,event,correlation_id)"
      + " VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [randomUUID(), actor.userId, actor.sessionId, tenantId, membershipId, event, correlation],
    );
  }
}
