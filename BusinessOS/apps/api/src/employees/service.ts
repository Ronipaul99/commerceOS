import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import type { AuditCapture } from "../audit-history/capture.js";
import { invalid, requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { apiTelemetry } from "../observability.js";
import { equal, mac, randomProof, seal } from "../owner-auth/crypto.js";
import { emailAddress } from "../owner-auth/service.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { InviteRole, RoleAdministrationService } from "../role-administration/service.js";
import type { WorkspaceService } from "../workspaces/service.js";

type Scope = RequestContext["auth"];
type Actor = { tenantId: string; membershipId: string; userId: string };
type Employee = { id: string; display_name: string; employment_status: "ACTIVE" | "TERMINATED"; membership_id: string | null;
  version: number; created_at: Date; terminated_at: Date | null };
type InviteState = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";
type DeliveryState = "QUEUED" | "SENDING" | "DELAYED" | "DELIVERED" | "FAILED" | "CANCELLED";
type Invite = { id: string; tenant_id: string; employee_id: string; branch_id: string; role_code: InviteRole["roleCode"]; role_revision: number;
  issuer_member_id: string; issuer_user_id: string; max_approval_quantity: string | null; approval_unit_code: string | null;
  status: InviteState; version: number; expires_at: Date; assignment_expires_at: Date; recipient_digest: Buffer;
  accepted_at: Date | null; accepted_member_id: string | null; accepted_user_id: string | null; accept_key: Buffer | null; delivery_status: DeliveryState };
type AuditAction = "CREATED" | "INVITED" | "INVITATION_REVOKED" | "ACCEPTED" | "OFFBOARDED";
type Reason = "EMPLOYMENT_ENDED" | "ACCESS_REMOVED" | "INVITE_REPLACED";
type Write = { key: string; match?: string; requestId: string };
type Pointer = { employee_id: string; invitation_id: string | null };
type Connection = { tx: Sql; actor: Actor };
export type IssueInvite = InviteRole & { email: string; assignmentExpiresAt: Date };
export type EmployeeFixturePolicy = { entitled: (tenantId: string) => boolean };
export const deliveryPurpose = (tenant: string, id: string) => "staff-invite-delivery:" + tenant + ":" + id;
const day = 86400000;
const cursorPurpose = "employee-directory";
const unavailable = () => new NotFoundException({ code: "INVITATION_UNAVAILABLE", message: "This invitation is unavailable." });
const conflict = (message: string) => new ConflictException({ code: "EMPLOYEE_STATE_CONFLICT", message });
const byEmployee = "SELECT i.*,d.status AS delivery_status FROM employee_invitations i JOIN employee_invite_delivery d"
  + " ON d.tenant_id=i.tenant_id AND d.invite_id=i.id WHERE i.tenant_id=$1 AND i.employee_id=$2"
  + " ORDER BY i.created_at DESC,i.id DESC LIMIT 1";

export class EmployeeService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly roles: RoleAdministrationService, private readonly policy: EmployeeFixturePolicy, private readonly auditHistory?: AuditCapture) {}

  private async owner<T>(scope: Scope, writing: boolean, work: (connection: Connection) => Promise<T>) {
    if (!this.policy.entitled(scope.tenantId)) throw new ForbiddenException();
    if (!await this.identity.limit("employees:" + (writing ? "write:" : "read:") + scope.tenantId + ":" + scope.principal.id,
      writing ? 30 : 120, 60)) throw new HttpException("Team request limit reached", 429);
    return this.run(writing ? "employees.write" : "employees.read", async tx => {
      const actor = await this.workspaces.lockOnboarding(tx, scope);
      if (!actor.elevated || !this.policy.entitled(actor.tenantId)) throw new ForbiddenException();
      return work({ tx, actor });
    });
  }

  private async run<T>(name: "employees.read" | "employees.write" | "employees.accept", work: (tx: Sql) => Promise<T>) {
    const observation = apiTelemetry.begin(name);
    try {
      const result = await observation.run(() => this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL lock_timeout='1500ms'");
        await tx.query("SET LOCAL statement_timeout='3500ms'");
        return work(tx);
      }));
      observation.end("ok");
      return result;
    } catch (error) {
      observation.end(error instanceof HttpException && error.getStatus() < 500 ? "denied" : "error");
      if (error instanceof Error && "code" in error && ["55P03", "57014", "40P01"].includes(String(error.code))) {
        throw new ServiceUnavailableException();
      }
      throw error;
    }
  }

  private inviteView(row: Invite) {
    const status = row.status === "PENDING" && +row.expires_at <= +this.identity.now() ? "EXPIRED" : row.status;
    return { id: row.id, employeeId: row.employee_id, branchId: row.branch_id, roleCode: row.role_code, roleRevision: row.role_revision,
      status, deliveryStatus: row.delivery_status, expiresAt: row.expires_at.toISOString(),
      assignmentExpiresAt: row.assignment_expires_at.toISOString(), version: row.version };
  }

  private employeeView(row: Employee, invitation: Invite | null) {
    return { id: row.id, displayName: row.display_name, employmentStatus: row.employment_status, memberId: row.membership_id,
      invitation: invitation ? this.inviteView(invitation) : null, version: row.version,
      createdAt: row.created_at.toISOString(), terminatedAt: row.terminated_at?.toISOString() ?? null };
  }

  private async employee(tx: Sql, tenant: string, id: string, lock = false) {
    const { rows: [row] } = await tx.query<Employee>("SELECT * FROM employees WHERE tenant_id=$1 AND id=$2" + (lock ? " FOR UPDATE" : ""),
      [tenant, id]);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async invitation(tx: Sql, tenant: string, id: string, lock = false) {
    const { rows: [row] } = await tx.query<Invite>("SELECT i.*,d.status AS delivery_status FROM employee_invitations i"
      + " JOIN employee_invite_delivery d ON d.tenant_id=i.tenant_id AND d.invite_id=i.id"
      + " WHERE i.tenant_id=$1 AND i.id=$2" + (lock ? " FOR UPDATE OF i" : ""), [tenant, id]);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async employeeDetail(tx: Sql, tenant: string, row: Employee) {
    const { rows: [invite] } = await tx.query<Invite>(byEmployee, [tenant, row.id]);
    return this.employeeView(row, invite ?? null);
  }

  list(scope: Scope, { limit, cursor }: { limit: number; cursor?: string }) {
    return this.owner(scope, false, async ({ tx, actor }) => {
      const tag = (id: string) => mac(this.identity.keys.lookup, cursorPurpose, actor.tenantId, actor.membershipId, scope.revision, id)
        .toString("base64url");
      let after: string | null = null;
      if (cursor) {
        const parts = /^([a-f0-9-]{36})_([A-Za-z0-9_-]{43})$/.exec(cursor);
        if (!parts || tag(parts[1]!) !== parts[2]) invalid("cursor");
        after = parts[1]!;
      }
      const { rows } = await tx.query<Employee & { invite: Invite | null }>(
        "SELECT e.*, row_to_json(last_invite) AS invite FROM (SELECT * FROM employees WHERE tenant_id=$1"
        + " AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3) e"
        + " LEFT JOIN LATERAL (SELECT i.id,i.employee_id,i.branch_id,i.role_code,i.role_revision,i.status,i.version,"
        + "i.expires_at,i.assignment_expires_at,d.status AS delivery_status FROM employee_invitations i"
        + " JOIN employee_invite_delivery d ON d.tenant_id=i.tenant_id AND d.invite_id=i.id"
        + " WHERE i.tenant_id=e.tenant_id AND i.employee_id=e.id ORDER BY i.created_at DESC,i.id DESC LIMIT 1) last_invite ON true ORDER BY e.id",
      [actor.tenantId, after, limit + 1]);
      const items = rows.slice(0, limit).map(({ invite, ...row }) => this.employeeView(row, invite
        ? { ...invite, expires_at: new Date(invite.expires_at), assignment_expires_at: new Date(invite.assignment_expires_at) } : null));
      const last = items.at(-1)?.id;
      return { items, nextCursor: last && rows.length > limit ? last + "_" + tag(last) : null };
    });
  }

  get(scope: Scope, id: string) {
    return this.owner(scope, false, async ({ tx, actor }) => this.employeeDetail(tx, actor.tenantId, await this.employee(tx, actor.tenantId, id)));
  }

  getInvite(scope: Scope, id: string) {
    return this.owner(scope, false, async ({ tx, actor }) => this.inviteView(await this.invitation(tx, actor.tenantId, id)));
  }

  private async prior({ tx, actor }: Connection, key: string, fingerprint: string) {
    const { rows: [prior] } = await tx.query<Pointer & { fingerprint: string }>(
      "SELECT employee_id,invitation_id,fingerprint FROM employee_commands WHERE tenant_id=$1 AND actor_membership_id=$2 AND idempotency_key=$3",
      [actor.tenantId, actor.membershipId, key]);
    if (prior) requireMatchingFingerprint(prior.fingerprint, fingerprint);
    return prior;
  }

  private async remember({ tx, actor }: Connection, write: Write, fingerprint: string, employee: string, invite: string | null = null) {
    await tx.query("INSERT INTO employee_commands(tenant_id,actor_membership_id,actor_user_id,idempotency_key,fingerprint,employee_id,invitation_id)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7)", [actor.tenantId, actor.membershipId, actor.userId, write.key, fingerprint, employee, invite]);
  }

  private hash(action: string, write: Write, ...fields: unknown[]) {
    return mac(this.identity.keys.lookup, "employee-command", JSON.stringify([action, write.match, ...fields])).toString("hex");
  }

  private async audit(tx: Sql, actor: Actor, employee: string, action: AuditAction, requestId: string, invite: string | null = null,
    reason: Reason | null = null) {
    const sourceId = randomUUID();
    await tx.query("INSERT INTO employee_access_audit(tenant_id,id,employee_id,invitation_id,actor_membership_id,actor_user_id,action,reason,request_id)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", [actor.tenantId, sourceId, employee, invite, actor.membershipId, actor.userId, action, reason, requestId]);
    if (this.auditHistory) {
      const states = { CREATED: [null, "ACTIVE"], INVITED: [null, "PENDING"], INVITATION_REVOKED: ["PENDING", "REVOKED"],
        ACCEPTED: ["PENDING", "ACCEPTED"], OFFBOARDED: ["ACTIVE", "TERMINATED"] } as const;
      const [before, after] = states[action];
      await this.auditHistory.append(tx, { tenantId: actor.tenantId, branchId: null, action: `EMPLOYEE_${action}`,
        actor: { kind: "MEMBER", memberId: actor.membershipId, userId: actor.userId }, resourceId: employee, sourceId, sourceVersion: 1,
        requestId, reason: reason ?? (action === "CREATED" ? "CREATED" : "INVITATION_EVENT"),
        ...(invite ? { related: { kind: "INVITATION" as const, id: invite } } : {}), changes: [{ field: "status", before, after }] });
    }
  }

  private async publish(tx: Sql, tenant: string, employee: string, type: "issued" | "accepted" | "offboarded", version: number, invite: Invite | null) {
    const id = randomUUID(), aggregateId = invite?.id ?? employee;
    const eventType = type === "offboarded" ? "staff.employee.offboarded" : "staff.invitation." + type;
    await tx.query("INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,aggregate_id,"
      + "aggregate_version,correlation_id,causation_id,payload,consumer) VALUES($1,$2,$3,$4,1,$5,$6,$7,$1,$1,$8,$9)",
    [id, tenant, invite?.branch_id ?? null, eventType, invite ? "STAFF_INVITATION" : "EMPLOYEE", aggregateId, version,
      JSON.stringify({ employeeId: employee, invitationId: invite?.id ?? null, version }),
      type === "issued" ? "staff-invite-delivery" : "staff-access-audit"]);
  }

  create(scope: Scope, displayName: string, write: Write) {
    return this.owner(scope, true, async context => {
      const { tx, actor } = context, fingerprint = this.hash("create", write, displayName);
      const past = await this.prior(context, write.key, fingerprint);
      if (past) return this.employeeDetail(tx, actor.tenantId, await this.employee(tx, actor.tenantId, past.employee_id));
      const { rows: [row] } = await tx.query<Employee>(
        "INSERT INTO employees(tenant_id,id,display_name) VALUES($1,$2,$3) RETURNING *", [actor.tenantId, randomUUID(), displayName]);
      await this.audit(tx, actor, row!.id, "CREATED", write.requestId);
      await this.remember(context, write, fingerprint, row!.id);
      return this.employeeView(row!, null);
    });
  }

  issue(scope: Scope, id: string, input: IssueInvite, write: Write) {
    return this.owner(scope, true, async context => {
      const { tx, actor } = context, tenant = actor.tenantId;
      const email = emailAddress(input.email), fingerprint = this.hash("issue", write, id, { ...input, email });
      const past = await this.prior(context, write.key, fingerprint);
      if (past) return this.inviteView(await this.invitation(tx, tenant, past.invitation_id!));
      if (!await this.identity.limit("staff-invite:" + tenant + ":" + actor.userId, 10, 60)) throw new HttpException("Invitation limit reached", 429);
      const employee = await this.employee(tx, tenant, id, true);
      requireCurrentVersion(write.match, employee.version);
      if (employee.employment_status !== "ACTIVE" || employee.membership_id) throw conflict("This employee is already linked or offboarded.");
      const now = +this.identity.now(), expiry = new Date(now + day);
      if (+input.assignmentExpiresAt <= +expiry || +input.assignmentExpiresAt > now + 90 * day) {
        throw new HttpException({ code: "INVALID_ASSIGNMENT_EXPIRY", message: "Choose an expiry after the invite expires and within 90 days." }, 422);
      }
      await this.roles.validateStaffRole(tx, tenant, input);
      const { rows: expired } = await tx.query<{ id: string }>("UPDATE employee_invitations SET status='EXPIRED',version=version+1"
        + " WHERE tenant_id=$1 AND employee_id=$2 AND status='PENDING' AND expires_at<=clock_timestamp() RETURNING id", [tenant, id]);
      for (const row of expired) await this.discard(tx, tenant, row.id);
      const { rows: [quota] } = await tx.query<{ count: number; has_pending: boolean }>("SELECT count(*)::int AS count,"
        + "coalesce(bool_or(employee_id=$2),false) AS has_pending FROM employee_invitations"
        + " WHERE tenant_id=$1 AND status='PENDING' AND expires_at>clock_timestamp()", [tenant, id]);
      if (quota!.has_pending) throw conflict("Revoke the pending invitation before issuing another.");
      if (quota!.count >= 10) throw new HttpException("Invitation limit reached", 429);
      const inviteId = randomUUID(), proof = randomProof();
      const { rows: [invite] } = await tx.query<Invite>("INSERT INTO employee_invitations(tenant_id,id,employee_id,issuer_member_id,issuer_user_id,branch_id,"
        + "role_code,role_revision,max_approval_quantity,approval_unit_code,recipient_digest,proof_digest,expires_at,assignment_expires_at)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *", [tenant, inviteId, id, actor.membershipId, actor.userId,
        input.branchId, input.roleCode, input.roleRevision, input.maxApprovalQuantity, input.approvalUnitCode,
        this.identity.staffRecipientDigest(email), this.proof(tenant, proof), expiry, input.assignmentExpiresAt]);
      await tx.query("INSERT INTO employee_invite_delivery(tenant_id,invite_id,payload) VALUES($1,$2,$3)",
        [tenant, inviteId, seal(this.identity.keys.sealing, deliveryPurpose(tenant, inviteId), { email, proof })]);
      await tx.query("UPDATE employees SET version=version+1 WHERE tenant_id=$1 AND id=$2", [tenant, id]);
      await this.audit(tx, actor, id, "INVITED", write.requestId, inviteId);
      await this.publish(tx, tenant, id, "issued", invite!.version, invite!);
      await this.remember(context, write, fingerprint, id, inviteId);
      return this.inviteView({ ...invite!, delivery_status: "QUEUED" });
    });
  }

  private proof(tenant: string, value: string) {
    return mac(this.identity.keys.lookup, "staff-invitation-v1", tenant, value);
  }

  async accept(user: { userId: string; sessionId: string }, tenant: string, proof: string, write: Write) {
    if (!this.policy.entitled(tenant)) throw unavailable();
    if (!await this.identity.limit("staff-accept:" + user.userId, 20, 60)) throw new HttpException("Invitation limit reached", 429);
    return this.run("employees.accept", async tx => {
      if (!await this.identity.lockVerifiedSession(tx, user.userId, user.sessionId)) throw new UnauthorizedException();
      if (!await this.workspaces.lockStaffInviteTenant(tx, tenant)) throw unavailable();
      const { rows: [source] } = await tx.query<Invite>(
        "SELECT * FROM employee_invitations WHERE tenant_id=$1 AND proof_digest=$2", [tenant, this.proof(tenant, proof)]);
      if (!source || !await this.identity.matchesStaffRecipient(tx, user.userId, source.recipient_digest)) throw unavailable();
      const employee = await this.employee(tx, tenant, source.employee_id, true);
      const invite = await this.invitation(tx, tenant, source.id, true);
      const key = mac(this.identity.keys.lookup, "staff-accept-retry", tenant, invite.id, user.userId, write.key);
      const result = (membershipId: string, acceptedAt: Date) => ({ workspaceId: tenant, employeeId: employee.id,
        membershipId, acceptedAt: acceptedAt.toISOString() });
      if (invite.status === "ACCEPTED" && invite.accepted_user_id === user.userId && invite.accept_key && equal(invite.accept_key, key)
          && employee.employment_status === "ACTIVE"
          && await this.workspaces.activeInvitedMember(tx, tenant, invite.accepted_member_id, user.userId)) {
        return result(invite.accepted_member_id!, invite.accepted_at!);
      }
      if (invite.status !== "PENDING" || +invite.expires_at <= +this.identity.now() || employee.employment_status !== "ACTIVE"
          || employee.membership_id || invite.issuer_user_id === user.userId
          || !await this.workspaces.activeStaffInviter(tx, tenant, invite.issuer_member_id, invite.issuer_user_id)) throw unavailable();
      const role = { branchId: invite.branch_id, roleCode: invite.role_code, roleRevision: invite.role_revision,
        maxApprovalQuantity: invite.max_approval_quantity, approvalUnitCode: invite.approval_unit_code };
      try { await this.roles.validateStaffRole(tx, tenant, role); }
      catch (error) {
        if (error instanceof HttpException && error.getStatus() < 500) throw unavailable();
        throw error;
      }
      const membershipId = await this.workspaces.addInvitedMember(tx, tenant, user.userId);
      if (!membershipId) throw unavailable();
      const issuer = { tenantId: tenant, membershipId: invite.issuer_member_id, userId: invite.issuer_user_id };
      await this.roles.assignInvitedRole(tx, issuer, { ...role, membershipId }, user.userId, invite.assignment_expires_at, write.requestId);
      await tx.query("UPDATE employees SET membership_id=$3,user_id=$4,version=version+1 WHERE tenant_id=$1 AND id=$2",
        [tenant, employee.id, membershipId, user.userId]);
      const { rows: [committed] } = await tx.query<Invite>("UPDATE employee_invitations SET status='ACCEPTED',version=version+1,"
        + " accepted_at=clock_timestamp(),accepted_member_id=$3,accepted_user_id=$4,accept_key=$5"
        + " WHERE tenant_id=$1 AND id=$2 AND status='PENDING' AND expires_at>clock_timestamp() RETURNING *",
      [tenant, invite.id, membershipId, user.userId, key]);
      if (!committed) throw unavailable();
      await this.discard(tx, tenant, invite.id);
      await this.audit(tx, { tenantId: tenant, membershipId, userId: user.userId }, employee.id, "ACCEPTED", write.requestId, invite.id);
      await this.publish(tx, tenant, employee.id, "accepted", committed.version, committed);
      return result(membershipId, committed.accepted_at!);
    });
  }

  private async discard(tx: Sql, tenant: string, invite: string) {
    const { rows } = await tx.query("UPDATE employee_invite_delivery SET status='CANCELLED',payload=NULL,lease_until=NULL,generation=generation+1"
      + " WHERE tenant_id=$1 AND invite_id=$2 AND status IN ('QUEUED','SENDING','DELAYED') RETURNING invite_id", [tenant, invite]);
    if (rows.length) await tx.query("UPDATE outbox_events SET state='COMPLETED',updated_at=clock_timestamp()"
      + " WHERE tenant_id=$1 AND aggregate_id=$2 AND event_type='staff.invitation.issued' AND state='READY'", [tenant, invite]);
  }

  revoke(scope: Scope, id: string, reason: "INVITE_REPLACED" | "ACCESS_REMOVED", write: Write) {
    return this.owner(scope, true, async context => {
      const { tx, actor } = context, tenant = actor.tenantId, fingerprint = this.hash("revoke", write, id, reason);
      const past = await this.prior(context, write.key, fingerprint);
      if (past) return this.inviteView(await this.invitation(tx, tenant, id));
      const invite = await this.invitation(tx, tenant, id, true);
      requireCurrentVersion(write.match, invite.version);
      if (invite.status !== "PENDING") throw conflict("This invitation is already closed.");
      await tx.query("UPDATE employee_invitations SET status='REVOKED',version=version+1 WHERE tenant_id=$1 AND id=$2", [tenant, id]);
      await this.discard(tx, tenant, id);
      await tx.query("UPDATE employees SET version=version+1 WHERE tenant_id=$1 AND id=$2", [tenant, invite.employee_id]);
      await this.audit(tx, actor, invite.employee_id, "INVITATION_REVOKED", write.requestId, id, reason);
      await this.remember(context, write, fingerprint, invite.employee_id, id);
      return this.inviteView(await this.invitation(tx, tenant, id));
    });
  }

  offboard(scope: Scope, id: string, reason: "EMPLOYMENT_ENDED" | "ACCESS_REMOVED", write: Write) {
    return this.owner(scope, true, async context => {
      const { tx, actor } = context, tenant = actor.tenantId, fingerprint = this.hash("offboard", write, id, reason);
      const past = await this.prior(context, write.key, fingerprint);
      if (past) return this.employeeDetail(tx, tenant, await this.employee(tx, tenant, id));
      const employee = await this.employee(tx, tenant, id, true);
      requireCurrentVersion(write.match, employee.version);
      if (employee.employment_status !== "ACTIVE") throw conflict("This employee was already offboarded.");
      if (employee.membership_id) {
        await this.workspaces.suspendInvitedMember(tx, tenant, employee.membership_id);
        await this.roles.revokeStaffRoles(tx, actor, employee.membership_id, write.requestId);
      }
      const { rows: pending } = await tx.query<{ id: string }>("UPDATE employee_invitations SET status='REVOKED',version=version+1"
        + " WHERE tenant_id=$1 AND employee_id=$2 AND status='PENDING' RETURNING id", [tenant, id]);
      for (const invite of pending) await this.discard(tx, tenant, invite.id);
      const { rows: [updated] } = await tx.query<Employee>("UPDATE employees SET employment_status='TERMINATED',terminated_at=clock_timestamp(),"
        + "termination_reason=$3,version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING *", [tenant, id, reason]);
      await this.audit(tx, actor, id, "OFFBOARDED", write.requestId, null, reason);
      await this.publish(tx, tenant, id, "offboarded", updated!.version, null);
      await this.remember(context, write, fingerprint, id);
      return this.employeeDetail(tx, tenant, updated!);
    });
  }
}
