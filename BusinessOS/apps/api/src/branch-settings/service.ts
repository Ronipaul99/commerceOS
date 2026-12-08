import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import { delta, isAction } from "../audit-history/capture.js";
import type { Action as AuditAction, AuditCapture, Reason, Value } from "../audit-history/capture.js";
import { apiTelemetry } from "../observability.js";
import { invalid, requireCurrentVersion } from "../http/contract.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";

type Scope = RequestContext["auth"];
type Access = { canManage: boolean; branchIds: readonly string[]; registerBranchIds?: readonly string[] };
export type BranchPolicy = (tx: Sql, tenantId: string, membershipId: string) => Promise<Access>;
export type Resource = "locations" | "registers";
export type LocationKind = "WAREHOUSE" | "IN_STORE";
export type NamedResource = { code: string; name: string };
export type BranchCreate = NamedResource & { initialLocation: NamedResource & { kind: LocationKind } };
export type BranchUpdate = {
  name: string; status: "ACTIVE" | "ARCHIVED"; primaryLocationId: string; fulfillmentOriginId: string;
  operatingHours: { weekday: number; start: string; end: string }[] | null; hoursTimezone: string | null;
};
type ChildWrite = NamedResource & { kind?: LocationKind; stockLocationId?: string };
type View = { id: string; version: number; [field: string]: unknown };
type Query = { limit: number; cursor?: string };
type Action = "CREATED" | "UPDATED" | "REMOVED" | "DEFAULT_CHANGED";
type Transaction = { tx: Sql; tenantId: string; membershipId: string; canManage: boolean; owner: boolean;
  branchIds: readonly string[]; registerBranchIds?: readonly string[] };
type Change = { result: View; branchId: string; action: string; before?: View; previousDefault?: View[] };

const branchFields = 'id,code,name,status,is_default AS "isDefault",primary_location_id AS "primaryLocationId",'
  + 'fulfillment_origin_id AS "fulfillmentOriginId",operating_hours AS "operatingHours",hours_timezone AS "hoursTimezone",'
  + 'version,updated_at AS "updatedAt"';
const childTable = { locations: "stock_locations", registers: "cash_registers" };
const childFields = (resource: Resource) => 'id,code,name,version,updated_at AS "updatedAt",'
  + (resource === "locations" ? "kind" : 'stock_location_id AS "stockLocationId"');
const conflict = (code: string, message: string) => new ConflictException({ code, message });
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export class BranchSettingsService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspaces: WorkspaceService,
    private readonly policy: BranchPolicy, private readonly auditHistory?: AuditCapture) {}

  async list(scope: Scope, query: Query, branchId?: string, resource?: Resource) {
    return this.withAuthority(scope, false, async context => {
      const { tx, tenantId, membershipId, canManage, owner, branchIds } = context;
      const prefix = [tenantId, membershipId, resource ?? "branches", branchId ?? ""].join(":") + ":";
      const encode = (id: string) => Buffer.from(prefix + id).toString("base64url");
      let after: string | null = null;
      if (query.cursor) {
        const decoded = Buffer.from(query.cursor, "base64url").toString("utf8");
        const id = decoded.slice(prefix.length);
        if (!decoded.startsWith(prefix) || !uuid.test(id) || encode(id) !== query.cursor) invalid("cursor");
        after = id;
      }
      let rows: View[];
      if (branchId && resource) {
        await this.branch(context, branchId);
        if (resource === "registers" && !owner && context.registerBranchIds && !context.registerBranchIds.includes(branchId)) {
          return { items: [], canManage, nextCursor: null };
        }
        ({ rows } = await tx.query<View>(
          `SELECT ${childFields(resource)} FROM ${childTable[resource]} WHERE tenant_id=$1 AND branch_id=$2
           AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4`,
          [tenantId, branchId, after, query.limit + 1]));
      } else {
        ({ rows } = await tx.query<View>(
          `SELECT ${branchFields} FROM branches WHERE tenant_id=$1
           AND ($2 OR (status='ACTIVE' AND id=ANY($3::uuid[]))) AND ($4::uuid IS NULL OR id>$4)
           ORDER BY id LIMIT $5`,
          [tenantId, owner, branchIds, after, query.limit + 1]));
      }
      const items = rows.slice(0, query.limit);
      return { items, canManage, nextCursor: rows.length > query.limit ? encode(items.at(-1)!.id) : null };
    });
  }

  async current(scope: Scope, branchId: string) {
    return this.withAuthority(scope, false, context => this.branch(context, branchId));
  }

  async onboardingReferences(tx: Sql, tenantId: string, branchId?: string, locationIds: string[] = []) {
    const branch = branchId ? (await tx.query<{
      id: string; status: string; version: number; primary_location_id: string; fulfillment_origin_id: string;
    }>("SELECT id,status,version,primary_location_id,fulfillment_origin_id FROM branches WHERE tenant_id=$1 AND id=$2 FOR SHARE",
      [tenantId, branchId])).rows[0] : undefined;
    const { rows: locations } = await tx.query<{ id: string; branch_id: string; version: number; active: boolean }>(
      "SELECT l.id,l.branch_id,l.version,b.status='ACTIVE' AS active FROM stock_locations l JOIN branches b"
      + " ON b.tenant_id=l.tenant_id AND b.id=l.branch_id WHERE l.tenant_id=$1 AND l.id=ANY($2::uuid[])"
      + " ORDER BY l.id FOR SHARE OF l,b", [tenantId, locationIds]);
    return { branch, locations };
  }

  createBranch(scope: Scope, key: string, input: BranchCreate, requestId: string) {
    return this.change(scope, key, ["create-branch", input], requestId, async context => {
      const { tx, tenantId } = context;
      const id = randomUUID(), location = randomUUID();
      const { rows: [result] } = await tx.query<View>(
        `INSERT INTO branches(id,tenant_id,code,name,is_default,primary_location_id,fulfillment_origin_id)
         VALUES($1,$2,$3,$4,NOT EXISTS(SELECT 1 FROM branches WHERE tenant_id=$2),$5,$5) RETURNING ${branchFields}`,
        [id, tenantId, input.code, input.name, location]);
      await tx.query("INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind) VALUES($1,$2,$3,$4,$5,$6)",
        [location, tenantId, id, input.initialLocation.code, input.initialLocation.name, input.initialLocation.kind]);
      return { result: result!, branchId: id, action: "BRANCH_CREATED" };
    });
  }

  changeBranch(scope: Scope, key: string, id: string, match: string | undefined, requestId: string,
    command: BranchUpdate | "remove" | "set-default") {
    return this.change(scope, key, [id, match, command], requestId, async context => {
      const { tx, tenantId } = context;
      const old = await this.branch(context, id);
      requireCurrentVersion(match, old.version);
      if (command === "remove") {
        if (old.isDefault) throw conflict("DEFAULT_BRANCH_REQUIRED", "Choose a different default branch first.");
        await this.auditHistory?.retainBranch(tx, tenantId, id);
        await tx.query("DELETE FROM stock_locations WHERE tenant_id=$1 AND branch_id=$2", [tenantId, id]);
        await tx.query("DELETE FROM branches WHERE tenant_id=$1 AND id=$2", [tenantId, id]);
        return { result: { id, version: old.version }, before: old, branchId: id, action: "BRANCH_REMOVED" };
      }
      if (command === "set-default") {
        if (old.status !== "ACTIVE") throw conflict("BRANCH_ARCHIVED", "Choose an active branch.");
        const { rows: previousDefault } = await tx.query<View>(
          `UPDATE branches SET is_default=false,version=version+1,updated_at=now()
           WHERE tenant_id=$1 AND is_default AND id<>$2 RETURNING ${branchFields}`, [tenantId, id]);
        const { rows: [result] } = await tx.query<View>(
          `UPDATE branches SET is_default=true,version=version+1,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING ${branchFields}`,
          [tenantId, id]);
        return { result: result!, before: old, previousDefault, branchId: id, action: "DEFAULT_CHANGED" };
      }
      if (command.status === "ARCHIVED" && old.isDefault) {
        throw conflict("DEFAULT_BRANCH_REQUIRED", "Choose a different default branch first.");
      }
      if (command.status === "ARCHIVED") {
        const { rows } = await tx.query("SELECT 1 FROM cash_registers WHERE tenant_id=$1 AND branch_id=$2 LIMIT 1", [tenantId, id]);
        if (rows.length) throw conflict("ACTIVE_REFERENCES", "Remove linked registers before archiving this branch.");
      }
      await this.child(context, id, "locations", command.primaryLocationId);
      await this.child(context, id, "locations", command.fulfillmentOriginId);
      const { rows: [result] } = await tx.query<View>(
        `UPDATE branches SET name=$3,status=$4,primary_location_id=$5,fulfillment_origin_id=$6,operating_hours=$7,
         hours_timezone=$8,version=version+1,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING ${branchFields}`,
        [tenantId, id, command.name, command.status, command.primaryLocationId, command.fulfillmentOriginId,
          command.operatingHours === null ? null : JSON.stringify(command.operatingHours), command.hoursTimezone]);
      return { result: result!, before: old, branchId: id, action: "BRANCH_UPDATED" };
    });
  }

  changeChild(scope: Scope, key: string, branchId: string, resource: Resource, requestId: string,
    action: Extract<Action, "CREATED" | "UPDATED" | "REMOVED">, input?: ChildWrite, id?: string, match?: string) {
    return this.change(scope, key, [branchId, resource, action, id, match, input], requestId, async context => {
      const { tx, tenantId } = context;
      const branch = await this.branch(context, branchId);
      if (action !== "REMOVED" && branch.status !== "ACTIVE") throw conflict("BRANCH_ARCHIVED", "This branch is archived.");
      const table = childTable[resource];
      const target = id ?? randomUUID();
      const writableColumn = resource === "locations" ? "kind" : "stock_location_id";
      const resourceName = resource === "locations" ? "LOCATION" : "REGISTER";
      if (input?.stockLocationId) await this.child(context, branchId, "locations", input.stockLocationId);
      let result: View | undefined;
      let before: View | undefined;
      if (action === "CREATED" && input) {
        ({ rows: [result] } = await tx.query<View>(
          `INSERT INTO ${table}(id,tenant_id,branch_id,code,name,${writableColumn}) VALUES($1,$2,$3,$4,$5,$6)
           RETURNING ${childFields(resource)}`, [target, tenantId, branchId, input.code, input.name, input.kind ?? input.stockLocationId]));
      } else {
        const old = await this.child(context, branchId, resource, target);
        before = old;
        requireCurrentVersion(match, old.version);
        if (action === "REMOVED") {
          if (resource === "locations" && [branch.primaryLocationId, branch.fulfillmentOriginId].includes(target)) {
            throw conflict("ACTIVE_REFERENCES", "Choose a different primary location and fulfillment origin first.");
          }
          await tx.query(`DELETE FROM ${table} WHERE tenant_id=$1 AND branch_id=$2 AND id=$3`, [tenantId, branchId, target]);
          result = { id: target, version: old.version };
        } else if (input) {
          ({ rows: [result] } = await tx.query<View>(
            `UPDATE ${table} SET name=$4,${writableColumn}=$5,version=version+1,updated_at=now()
             WHERE tenant_id=$1 AND branch_id=$2 AND id=$3 RETURNING ${childFields(resource)}`,
            [tenantId, branchId, target, input.name, input.kind ?? input.stockLocationId]));
        }
      }
      return { result: result!, before, branchId, action: `${resourceName}_${action}` };
    });
  }

  private async branch(context: Transaction, id: string) {
    const { tx, tenantId, owner, branchIds } = context;
    const { rows: [row] } = await tx.query<View>(
      `SELECT ${branchFields} FROM branches WHERE tenant_id=$1 AND id=$2 AND ($3 OR (status='ACTIVE' AND id=ANY($4::uuid[])))`,
      [tenantId, id, owner, branchIds]);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async child({ tx, tenantId }: Transaction, branchId: string, resource: Resource, id: string) {
    const { rows: [row] } = await tx.query<View>(
      `SELECT ${childFields(resource)} FROM ${childTable[resource]} WHERE tenant_id=$1 AND branch_id=$2 AND id=$3`,
      [tenantId, branchId, id]);
    if (!row) throw new NotFoundException();
    return row;
  }

  private async change(scope: Scope, key: string, input: unknown[], requestId: string, action: (context: Transaction) => Promise<Change>) {
    return this.withAuthority(scope, true, async context => {
      const { tx, tenantId, membershipId } = context;
      const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest();
      const { rows: [previous] } = await tx.query<{ fingerprint: Buffer; response: View }>(
        "SELECT fingerprint,response FROM branch_configuration_commands WHERE tenant_id=$1 AND membership_id=$2 AND idempotency_key=$3",
        [tenantId, membershipId, key]);
      if (previous) {
        if (!previous.fingerprint.equals(fingerprint)) throw conflict("IDEMPOTENCY_KEY_REUSE", "This key was used for another request.");
        return previous.response;
      }
      const change = await action(context);
      const sourceId = randomUUID();
      await tx.query(
        `INSERT INTO branch_settings_audit(id,tenant_id,membership_id,user_id,branch_id,resource_id,action,resource_version,request_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [sourceId, tenantId, membershipId, scope.principal.id, change.branchId, change.result.id, change.action,
          change.result.version, requestId]);
      if (this.auditHistory && isAction(change.action)) {
        await this.captureChange(context, scope.principal.id, change, change.action, requestId, sourceId);
      }
      await tx.query(
        `INSERT INTO branch_configuration_commands(tenant_id,membership_id,user_id,idempotency_key,fingerprint,response)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [tenantId, membershipId, scope.principal.id, key, fingerprint, JSON.stringify(change.result)]);
      return change.result;
    });
  }

  private async captureChange(context: Transaction, userId: string, change: Change, action: AuditAction, requestId: string, sourceId: string) {
    const { tx, tenantId, membershipId } = context;
    const after = action.endsWith("_REMOVED") ? undefined : change.result;
    const before = change.before;
    const field = (row: View | undefined, key: string): Value => (row?.[key] ?? null) as Value;
    const changes = delta("version", before?.version ?? null, after?.version ?? null);
    const reason: Reason = action === "DEFAULT_CHANGED" ? action : action.endsWith("_CREATED") ? "CREATED"
      : action.endsWith("_REMOVED") ? "REMOVED" : "UPDATED";
    if (action.startsWith("BRANCH_") || action === "DEFAULT_CHANGED") changes.push(
      ...delta("status", field(before, "status"), field(after, "status")),
      ...delta("isDefault", field(before, "isDefault"), field(after, "isDefault")),
      ...delta("primaryLocation", field(before, "primaryLocationId"), field(after, "primaryLocationId")),
      ...delta("fulfillmentLocation", field(before, "fulfillmentOriginId"), field(after, "fulfillmentOriginId")),
      ...delta("hoursConfigured", before ? !!before.operatingHours : null, after ? !!after.operatingHours : null),
    );
    if (action.startsWith("LOCATION_")) changes.push(...delta("locationKind", field(before, "kind"), field(after, "kind")));
    if (action.startsWith("REGISTER_")) changes.push(...delta("stockLocation", field(before, "stockLocationId"), field(after, "stockLocationId")));
    if (before && after && before.name !== after.name) changes.push(...delta("labelChanged", false, true));
    const actor = { kind: "MEMBER" as const, memberId: membershipId, userId };
    await this.auditHistory!.append(tx, { tenantId, branchId: change.branchId, actor, action, resourceId: change.result.id, sourceId,
      sourceVersion: change.result.version, requestId, reason, changes,
      ...(change.result.id === change.branchId ? {} : { related: { kind: "BRANCH" as const, id: change.branchId } }) });
    for (const [index, row] of (change.previousDefault ?? []).entries()) {
      await this.auditHistory!.append(tx, { tenantId, branchId: row.id, actor, action: "DEFAULT_CHANGED", resourceId: row.id,
        sourceId, sourceVersion: change.result.version, ordinal: index + 1, requestId, reason: "DEFAULT_CHANGED",
        changes: [...delta("isDefault", true, false), ...delta("version", row.version - 1, row.version)] });
    }
  }

  private async withAuthority<T>(scope: Scope, writing: boolean, action: (context: Transaction) => Promise<T>) {
    if (writing && this.identity.stageGoogleOnly) throw new ForbiddenException();
    const telemetry = apiTelemetry.begin(writing ? "branch-settings.write" : "branch-settings.read");
    try {
      if (!await this.identity.limit("branch-settings:" + scope.tenantId + ":" + scope.principal.id, writing ? 40 : 120, 60)) {
        throw new HttpException("Too many requests", 429);
      }
      const result = await telemetry.run(() => this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout = '2000ms'");
        await tx.query("SET LOCAL lock_timeout = '1200ms'");
        const live = await this.workspaces.lockAuthority(tx, scope.principal);
        if (!live?.membershipId) throw new ForbiddenException();
        if (scope.revision !== live.revision || scope.tenantId !== live.tenantId || scope.membershipId !== live.membershipId) {
          throw conflict("VERSION_CONFLICT", "The workspace selection has changed.");
        }
        const access = await this.policy(tx, live.tenantId, live.membershipId);
        const elevatedOwner = live.grants.some(grant => grant.resource === "workspace" && grant.action === "setup");
        const canManage = elevatedOwner && access.canManage;
        if (writing && !canManage) throw new ForbiddenException();
        const { rows } = await tx.query("SELECT 1 FROM tenant_memberships WHERE tenant_id=$1 AND id=$2 AND kind='OWNER'",
          [live.tenantId, live.membershipId]);
        return action({ tx, tenantId: live.tenantId, membershipId: live.membershipId, canManage, owner: rows.length === 1,
          branchIds: access.branchIds, registerBranchIds: access.registerBranchIds });
      }));
      telemetry.end("ok");
      return result;
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "23503") {
        telemetry.end("denied", 409);
        throw conflict("ACTIVE_REFERENCES", "This record is referenced by another business record.");
      }
      if (code === "23505") {
        telemetry.end("denied", 409);
        throw conflict("DUPLICATE_CODE", "This code is already in use.");
      }
      if (typeof code === "string" && (/^08/.test(code) ||
          ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "40P01", "40001"].includes(code))) {
        telemetry.end("error", 503);
        throw new ServiceUnavailableException();
      }
      const status = error instanceof HttpException ? error.getStatus() : 500;
      telemetry.end(status < 500 ? "denied" : "error", status);
      throw error;
    }
  }
}
