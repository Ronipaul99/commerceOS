import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import { delta } from "../audit-history/capture.js";
import type { AuditCapture } from "../audit-history/capture.js";
import { apiTelemetry } from "../observability.js";
import { invalid, requireCurrentVersion } from "../http/contract.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { permitsOperation, reviewedRule } from "./policy.js";
import type { EffectiveGrant, PermissionRequest, RoleCode, Rule } from "./policy.js";

type Scope = RequestContext["auth"];
type PageQuery = { limit: number; cursor?: string };
export type AssignRole = {
  membershipId: string; branchId: string; roleCode: RoleCode; roleRevision: number;
  maxApprovalQuantity: string | null; approvalUnitCode: string | null;
};
export type InviteRole = Omit<AssignRole, "membershipId">;
type StaffRoleActor = { tenantId: string; membershipId: string; userId: string };
export type RevokeReason = "RESPONSIBILITY_CHANGED" | "INCORRECT_ASSIGNMENT" | "ACCESS_REMOVED";
export type RoleAdministrationPolicy = (tx: Sql, tenantId: string) => Promise<{
  administerRoles: boolean; manageBranches: boolean; useOperationalPermissions: boolean; approvalUnitCodes: readonly string[];
}>;
type Policy = Awaited<ReturnType<RoleAdministrationPolicy>>;
type Authority = { tx: Sql; tenantId: string; membershipId: string; actorId: string; revision: string; canManage: boolean; policy: Policy };
type Assignment = AssignRole & { id: string; status: "ACTIVE" | "REVOKED"; version: number; createdAt: string; revokedAt: string | null };
type Template = { code: RoleCode; revision: number; displayName: string; limitKind: "NONE" | "STOCK_QUANTITY" };
type Change = { result: Assignment; action: "GRANTED" | "REVOKED"; before?: number; reason?: RevokeReason };
const assignmentFields = 'id,membership_id AS "membershipId",branch_id AS "branchId",role_code AS "roleCode",'
  + 'role_revision AS "roleRevision",status,version,max_approval_quantity::text AS "maxApprovalQuantity",'
  + 'approval_unit_code AS "approvalUnitCode",created_at AS "createdAt",revoked_at AS "revokedAt"';
const ruleFields = 'p.template_code AS "roleCode",p.template_revision AS "roleRevision",p.resource,p.action,p.scope,'
  + 'p.field_profile AS "fieldProfile",p.conditions,p.limit_kind AS "limitKind"';
const conflicts = (code: string, message: string) => new ConflictException({ code, message });
const compactUuid = (id: string) => id.replaceAll("-", "");
const splitUuid = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/;

function pagination(context: Authority, query: PageQuery, collection: string, filter = "") {
  const binding = createHash("sha256").update(JSON.stringify([context.tenantId, context.membershipId, context.revision, collection, filter]))
    .digest("base64url").slice(0, 18);
  let after: string | undefined;
  if (query.cursor) {
    // The cursor separator is unambiguous because the fixed-length digest is parsed separately.
    const prefix = query.cursor.slice(0, 18), encoded = query.cursor.slice(19);
    if (prefix !== binding || query.cursor[18] !== "_" || !/^[A-Za-z0-9_-]{1,175}$/.test(encoded)) invalid("cursor");
    after = Buffer.from(encoded, "base64url").toString("utf8");
    if (Buffer.from(after).toString("base64url") !== encoded) invalid("cursor");
  }
  return {
    after,
    page<T>(rows: T[], orderKey: (row: T) => string) {
      const items = rows.slice(0, query.limit);
      return { items, nextCursor: rows.length > query.limit
        ? binding + "_" + Buffer.from(orderKey(items.at(-1)!)).toString("base64url") : null };
    },
  };
}

function uuidCursor(key: string | undefined) {
  if (key === undefined) return null;
  const parts = splitUuid.exec(key);
  if (!parts) invalid("cursor");
  return parts.slice(1).join("-");
}

export class RoleAdministrationService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly policy: RoleAdministrationPolicy, private readonly auditHistory?: AuditCapture) {}

  permissions(scope: Scope, query: PageQuery) {
    return this.run(scope, false, async context => {
      const paging = pagination(context, query, "own-permissions");
      const rules = context.policy.useOperationalPermissions ? await this.activeGrants(
        context.tx, context.tenantId, context.membershipId, context.policy.approvalUnitCodes, { ...query, cursor: paging.after },
      ) : [];
      const page = paging.page(rules, grant => [grant.branchId, grant.roleCode, grant.resource, grant.action].join(":"));
      const [workspaceContextVersion, , membershipVersion] = context.revision.split(".").map(Number);
      return { workspaceContextVersion, membershipVersion, canManageRoles: context.canManage,
        items: page.items.map(grant => ({
          roleCode: grant.roleCode, roleRevision: grant.roleRevision, resource: grant.resource, action: grant.action,
          scope: grant.scope, branchId: grant.branchId, fieldProfile: grant.fieldProfile, conditions: grant.conditions,
          maxApprovalQuantity: grant.maxApprovalQuantity, approvalUnitCode: grant.approvalUnitCode,
        })), nextCursor: page.nextCursor };
    });
  }

  templates(scope: Scope, query: PageQuery) {
    return this.run(scope, false, async context => {
      this.requireManager(context);
      const paging = pagination(context, query, "templates");
      const { rows } = await context.tx.query<Template>(
        `SELECT code,revision,display_name AS "displayName",limit_kind AS "limitKind" FROM role_templates
         WHERE revision=1 AND code IN ('CASHIER_SALES','BRANCH_MANAGER_STOCK') AND ($1::text IS NULL OR code>$1)
         ORDER BY code LIMIT $2`, [paging.after ?? null, query.limit + 1]);
      const page = paging.page(rows, row => row.code);
      const { rows: rules } = await context.tx.query<Rule>(
        `SELECT ${ruleFields} FROM role_template_permissions p ORDER BY p.resource,p.action`);
      return { ...page, items: page.items.map(template => ({
        ...template, scope: "BRANCH",
        approvalUnitCodes: template.limitKind === "STOCK_QUANTITY" ? context.policy.approvalUnitCodes : [],
        permissions: rules.filter(rule => reviewedRule(rule) && rule.roleCode === template.code && rule.roleRevision === template.revision)
          .map(({ resource, action, scope, fieldProfile, conditions, limitKind }) => ({ resource, action, scope, fieldProfile, conditions, limitKind })),
      })) };
    });
  }

  members(scope: Scope, query: PageQuery) {
    return this.run(scope, false, async context => {
      this.requireManager(context);
      const paging = pagination(context, query, "members");
      const { rows } = await context.tx.query<{ membershipId: string; version: string; status: string }>(
        `SELECT m.id AS "membershipId",m.version,m.status FROM tenant_memberships m JOIN users u ON u.id=m.user_id
         WHERE m.tenant_id=$1 AND m.kind='MEMBER' AND m.status='ACTIVE' AND u.status='ACTIVE'
         AND ($2::uuid IS NULL OR m.id>$2) ORDER BY m.id LIMIT $3`,
        [context.tenantId, uuidCursor(paging.after), query.limit + 1]);
      const page = paging.page(rows, row => compactUuid(row.membershipId));
      return { ...page, items: page.items.map(row => ({
        ...row, version: Number(row.version), label: "Member " + row.membershipId.slice(0, 8),
      })) };
    });
  }

  assignments(scope: Scope, query: PageQuery, membershipId?: string) {
    return this.run(scope, false, async context => {
      this.requireManager(context);
      if (membershipId) await this.member(context, membershipId, false);
      const paging = pagination(context, query, "assignments", membershipId);
      const { rows } = await context.tx.query<Assignment>(
        `SELECT ${assignmentFields} FROM role_assignments WHERE tenant_id=$1 AND ($2::uuid IS NULL OR membership_id=$2)
         AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4`,
        [context.tenantId, membershipId ?? null, uuidCursor(paging.after), query.limit + 1]);
      return paging.page(rows, row => compactUuid(row.id));
    });
  }

  async grant(scope: Scope, key: string, match: string | undefined, requestId: string, input: AssignRole) {
    const result = await this.run(scope, true, async context => {
      if (input.membershipId === context.membershipId) {
        await this.audit(context, requestId, "SELF_ELEVATION_DENIED");
        return null;
      }
      this.requireManager(context);
      return this.change(context, key, ["grant", match, input], requestId, async () => {
        const { tx, tenantId, membershipId, actorId } = context;
        const target = await this.member(context, input.membershipId, true);
        requireCurrentVersion(match, Number(target.version));
        await this.validateRole(tx, tenantId, input, context.policy);
        await this.revokeStaffRoles(tx, { tenantId, membershipId, userId: actorId }, input.membershipId, requestId, input);
        const assignment = await this.insertAssignment(tx, { tenantId, membershipId, userId: actorId }, input, target.user_id, null);
        return { result: assignment, action: "GRANTED" };
      });
    });
    if (!result) throw new ForbiddenException({ code: "SELF_ELEVATION_DENIED", message: "You cannot assign a role to yourself." });
    return result;
  }

  private async validateRole(tx: Sql, tenant: string, input: InviteRole, policy: Policy) {
    const branch = await tx.query("SELECT 1 FROM branches WHERE tenant_id=$1 AND id=$2 AND status='ACTIVE' FOR KEY SHARE", [tenant, input.branchId]);
    const role = await tx.query("SELECT 1 FROM role_templates WHERE code=$1 AND revision=$2", [input.roleCode, input.roleRevision]);
    if (!branch.rows.length || !role.rows.length) throw new NotFoundException();
    if (input.approvalUnitCode && !policy.approvalUnitCodes.includes(input.approvalUnitCode)) {
      throw new HttpException({ code: "INVALID_APPROVAL_LIMIT", message: "Choose a configured approval unit." }, 422);
    }
  }

  async validateStaffRole(tx: Sql, tenant: string, input: InviteRole) {
    const policy = await this.policy(tx, tenant);
    if (!policy.administerRoles || !policy.useOperationalPermissions) throw new ForbiddenException();
    await this.validateRole(tx, tenant, input, policy);
  }

  private async insertAssignment(tx: Sql, actor: StaffRoleActor, input: AssignRole, userId: string, expiresAt: Date | null) {
    const { rows: [assignment] } = await tx.query<Assignment>(
      `INSERT INTO role_assignments(id,tenant_id,membership_id,user_id,branch_id,role_code,role_revision,max_approval_quantity,
       approval_unit_code,created_by_membership_id,created_by_user_id,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${assignmentFields}`,
      [randomUUID(), actor.tenantId, input.membershipId, userId, input.branchId, input.roleCode, input.roleRevision,
        input.maxApprovalQuantity, input.approvalUnitCode, actor.membershipId, actor.userId, expiresAt]);
    return assignment!;
  }

  async assignInvitedRole(tx: Sql, actor: StaffRoleActor, input: AssignRole, userId: string, expiresAt: Date, requestId: string) {
    const assignment = await this.insertAssignment(tx, actor, input, userId, expiresAt);
    await this.staffRoleAudit(tx, actor, assignment, "GRANTED", requestId, true);
  }

  async revokeStaffRoles(tx: Sql, actor: StaffRoleActor, target: string, requestId: string, expiredOnly?: InviteRole) {
    const { rows } = await tx.query<Assignment>(`UPDATE role_assignments SET status='REVOKED',version=version+1,
       revoked_at=clock_timestamp(),revoke_reason='ACCESS_REMOVED',revoked_by_membership_id=$3,revoked_by_user_id=$4
       WHERE tenant_id=$1 AND membership_id=$2 AND status='ACTIVE'
         AND ($5::uuid IS NULL OR (branch_id=$5 AND role_code=$6 AND expires_at<=clock_timestamp())) RETURNING ${assignmentFields}`,
    [actor.tenantId, target, actor.membershipId, actor.userId, expiredOnly?.branchId ?? null, expiredOnly?.roleCode ?? null]);
    for (const row of rows) await this.staffRoleAudit(tx, actor, row, "REVOKED", requestId);
  }

  private async staffRoleAudit(tx: Sql, actor: StaffRoleActor, row: Assignment, action: "GRANTED" | "REVOKED", requestId: string, timed = false) {
    await tx.query("INSERT INTO role_assignment_audit(id,tenant_id,actor_membership_id,actor_user_id,target_membership_id,"
      + "assignment_id,branch_id,action,before_version,after_version,reason_code,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    [randomUUID(), actor.tenantId, actor.membershipId, actor.userId, row.membershipId, row.id, row.branchId, action,
      action === "REVOKED" ? row.version - 1 : null, row.version, action === "REVOKED" ? "ACCESS_REMOVED" : null, requestId]);
    await this.captureAssignment(tx, actor, { result: row, action, ...(action === "REVOKED"
      ? { before: row.version - 1, reason: "ACCESS_REMOVED" as const } : {}) }, requestId, timed);
  }

  revoke(scope: Scope, key: string, match: string | undefined, requestId: string, id: string, reason: RevokeReason) {
    return this.run(scope, true, async context => {
      this.requireManager(context);
      return this.change(context, key, ["revoke", match, id, reason], requestId, async () => {
        const { tx, tenantId, membershipId, actorId } = context;
        const { rows: [current] } = await tx.query<Assignment>(
          `SELECT ${assignmentFields} FROM role_assignments WHERE tenant_id=$1 AND id=$2`, [tenantId, id]);
        if (!current) throw new NotFoundException();
        await this.member(context, current.membershipId, false);
        requireCurrentVersion(match, current.version);
        if (current.status !== "ACTIVE") throw conflicts("ASSIGNMENT_REVOKED", "This assignment was already revoked.");
        const { rows: [assignment] } = await tx.query<Assignment>(
          `UPDATE role_assignments SET status='REVOKED',version=version+1,revoked_at=now(),revoke_reason=$3,
           revoked_by_membership_id=$4,revoked_by_user_id=$5 WHERE tenant_id=$1 AND id=$2 RETURNING ${assignmentFields}`,
          [tenantId, id, reason, membershipId, actorId]);
        return { result: assignment!, action: "REVOKED", before: current.version, reason };
      });
    });
  }

  readonly branchAccess = async (tx: Sql, tenantId: string, membershipId: string) => {
    const policy = await this.policy(tx, tenantId);
    const grants = policy.useOperationalPermissions ? await this.activeGrants(tx, tenantId, membershipId, policy.approvalUnitCodes) : [];
    const branches = (resource: string) => [...new Set(grants.filter(grant => grant.resource === resource &&
      grant.action === "read" && grant.conditions.length === 0).map(grant => grant.branchId))];
    return { canManage: policy.manageBranches, branchIds: branches("branch"), registerBranchIds: branches("register") };
  };

  // Call inside the domain transaction, with object and related-row attributes resolved by that domain.
  async authorizeOperation(tx: Sql, scope: Scope, request: PermissionRequest) {
    const context = await this.current(tx, scope);
    const grants = context.policy.useOperationalPermissions ? await this.activeGrants(
      tx, context.tenantId, context.membershipId, context.policy.approvalUnitCodes,
    ) : [];
    if (!permitsOperation(context.tenantId, context.actorId, grants, request)) throw new ForbiddenException();
  }

  // Narrow lookup for the Inventory review queue. Do not infer approval from branch access.
  async stockChecker(tx: Sql, tenant: string, membership: string, branchId: string,
    object: { makerId: string; quantity: string; unitCode: string }) {
    const policy = await this.policy(tx,tenant);
    if (!policy.useOperationalPermissions) return;
    const member = (await tx.query<{user_id:string}>(
      "SELECT m.user_id FROM tenant_memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=$1"
      +" AND m.id=$2 AND m.kind='MEMBER' AND m.status='ACTIVE' AND u.status='ACTIVE' FOR SHARE OF m",
    [tenant,membership])).rows[0];
    if (!member) return;
    const grants = await this.activeGrants(tx,tenant,membership,policy.approvalUnitCodes);
    return grants.find(grant=>permitsOperation(tenant,member.user_id,[grant],{
      resource:"stock",action:"approve",fields:["requestId","version"],object:{tenantId:tenant,branchId,...object}
    }))?.maxApprovalQuantity;
  }

  private async activeGrants(tx: Sql, tenantId: string, membershipId: string, unitCodes: readonly string[], page?: PageQuery) {
    const sort = "concat_ws(':',a.branch_id,a.role_code,p.resource,p.action) COLLATE \"C\"";
    const { rows } = await tx.query<EffectiveGrant>(
      `SELECT ${ruleFields},a.branch_id AS "branchId",a.max_approval_quantity::text AS "maxApprovalQuantity",
       a.approval_unit_code AS "approvalUnitCode" FROM role_assignments a
       JOIN role_template_permissions p ON p.template_code=a.role_code AND p.template_revision=a.role_revision
       JOIN branches b ON b.tenant_id=a.tenant_id AND b.id=a.branch_id
       WHERE a.tenant_id=$1 AND a.membership_id=$2 AND a.status='ACTIVE' AND b.status='ACTIVE'
         AND (a.expires_at IS NULL OR a.expires_at>clock_timestamp())
         AND (p.limit_kind='NONE' OR a.approval_unit_code=ANY($3::text[]))
         AND ($4::text IS NULL OR ${sort}>$4) ORDER BY ${sort} LIMIT $5`,
      [tenantId, membershipId, unitCodes, page?.cursor ?? null, page ? page.limit + 1 : null]);
    return rows.filter(reviewedRule);
  }

  private requireManager(context: Authority) {
    if (!context.canManage) throw new ForbiddenException();
  }

  private async member({ tx, tenantId }: Authority, id: string, requireActive: boolean) {
    const { rows: [row] } = await tx.query<{ user_id: string; version: string }>(
      `SELECT m.user_id,m.version FROM tenant_memberships m JOIN users u ON u.id=m.user_id
       WHERE m.tenant_id=$1 AND m.id=$2 AND m.kind='MEMBER' AND (NOT $3 OR (m.status='ACTIVE' AND u.status='ACTIVE'))
       FOR UPDATE OF m`, [tenantId, id, requireActive]);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async change(context: Authority, key: string, canonical: unknown[], requestId: string, mutate: () => Promise<Change>) {
    const { tx, tenantId, membershipId, actorId } = context;
    const fingerprint = createHash("sha256").update(JSON.stringify(canonical)).digest();
    const { rows: [prior] } = await tx.query<{ fingerprint: Buffer; response: Assignment }>(
      "SELECT fingerprint,response FROM role_assignment_commands WHERE tenant_id=$1 AND actor_membership_id=$2 AND idempotency_key=$3",
      [tenantId, membershipId, key]);
    if (prior) {
      if (!prior.fingerprint.equals(fingerprint)) throw conflicts("IDEMPOTENCY_KEY_REUSE", "This key was used for another request.");
      return prior.response;
    }
    const change = await mutate();
    await tx.query("UPDATE tenant_memberships SET version=version+1 WHERE tenant_id=$1 AND id=$2", [tenantId, change.result.membershipId]);
    await this.audit(context, requestId, change.action, change);
    await tx.query(
      `INSERT INTO role_assignment_commands(tenant_id,actor_membership_id,actor_user_id,idempotency_key,assignment_id,fingerprint,response)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [tenantId, membershipId, actorId, key, change.result.id, fingerprint, JSON.stringify(change.result)]);
    return change.result;
  }

  private async audit(context: Authority, requestId: string, action: Change["action"] | "SELF_ELEVATION_DENIED", change?: Change) {
    await context.tx.query(
      `INSERT INTO role_assignment_audit(id,tenant_id,actor_membership_id,actor_user_id,target_membership_id,
       assignment_id,branch_id,action,before_version,after_version,reason_code,request_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [randomUUID(), context.tenantId, context.membershipId, context.actorId, change?.result.membershipId ?? null,
        change?.result.id ?? null, change?.result.branchId ?? null, action,
        change?.before ?? null, change?.result.version ?? null, change?.reason ?? null, requestId]);
    if (change) await this.captureAssignment(context.tx, { tenantId: context.tenantId, membershipId: context.membershipId,
      userId: context.actorId }, change, requestId);
  }

  private async captureAssignment(tx: Sql, actor: StaffRoleActor, change: Change, requestId: string, timed = false) {
    const row = change.result;
    await this.auditHistory?.append(tx, { tenantId: actor.tenantId, branchId: row.branchId, action: `ROLE_${change.action}`,
      actor: { kind: "MEMBER", memberId: actor.membershipId, userId: actor.userId }, resourceId: row.id, sourceVersion: row.version,
      requestId, reason: change.reason ?? `ROLE_${change.action}`, related: { kind: "MEMBERSHIP", id: row.membershipId },
      changes: [...delta("status", change.action === "GRANTED" ? null : "ACTIVE", row.status),
        ...delta("version", change.before ?? null, row.version),
        ...(change.action === "GRANTED" ? [...delta("role", null, row.roleCode), ...delta("expiresConfigured", null, timed)] : [])] });
  }

  private async current(tx: Sql, scope: Scope): Promise<Authority> {
    const live = await this.workspaces.lockAuthority(tx, scope.principal);
    if (!live?.membershipId) throw new ForbiddenException();
    if (live.tenantId !== scope.tenantId || live.membershipId !== scope.membershipId || live.revision !== scope.revision) {
      throw conflicts("VERSION_CONFLICT", "The workspace or its permissions changed. Reload and try again.");
    }
    const policy = await this.policy(tx, live.tenantId);
    const canManage = policy.administerRoles && live.grants.some(grant => grant.resource === "workspace" && grant.action === "setup");
    return { tx, tenantId: live.tenantId, membershipId: live.membershipId, actorId: scope.principal.id,
      revision: live.revision, canManage, policy };
  }

  private async run<T>(scope: Scope, writing: boolean, operation: (context: Authority) => Promise<T>) {
    const observation = apiTelemetry.begin(writing ? "permissions.write" : "permissions.read");
    try {
      const action = writing ? "write" : "read";
      if (!await this.identity.limit("permissions:" + action + ":" + scope.tenantId + ":" + scope.principal.id, writing ? 30 : 120, 60)) {
        throw new HttpException("Too many requests", 429);
      }
      const result = await observation.run(() => this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout = '2000ms'");
        await tx.query("SET LOCAL lock_timeout = '1200ms'");
        return operation(await this.current(tx, scope));
      }));
      observation.end(result === null ? "denied" : "ok", result === null ? 403 : undefined);
      return result;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "23505") {
        observation.end("denied", 409);
        throw conflicts("ASSIGNMENT_CONFLICT", "An active assignment already exists.");
      }
      if (typeof code === "string" && (/^08/.test(code) ||
          ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "40P01", "40001"].includes(code))) {
        observation.end("error", 503);
        throw new ServiceUnavailableException();
      }
      const status = error instanceof HttpException ? error.getStatus() : 500;
      observation.end(status < 500 ? "denied" : "error", status);
      throw error;
    }
  }
}
