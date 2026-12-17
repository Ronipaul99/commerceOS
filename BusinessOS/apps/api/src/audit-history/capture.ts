import { createHash, randomUUID } from "node:crypto";
import { mac, uuid } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";

export const categories = ["SETTINGS", "ACCESS", "INVENTORY", "AUDIT"] as const;
export type Category = typeof categories[number];
export type Reason = typeof reasons[number];
const reasons = ["STOCK_CHANGED","ROSTER_CHANGED","TALLY_MISMATCH","COUNT_ERROR","COUNT_CANCELLED","ASSIGNMENT_UNAVAILABLE","CREATED", "UPDATED", "REMOVED", "DEFAULT_CHANGED", "ROLE_GRANTED", "ROLE_REVOKED", "RESPONSIBILITY_CHANGED",
  "INCORRECT_ASSIGNMENT", "ACCESS_REMOVED", "PROFILE_DECISION", "WORKSPACE_ACTIVATED", "EMPLOYMENT_ENDED", "INVITE_REPLACED",
  "INVITATION_EVENT", "IMPORT_APPROVED", "IMPORT_ERROR", "IMPORT_STATUS", "SCOPED_EXPORT", "AUTHORIZED_CASE",
  "DAMAGED","DEFECTIVE","UNUSABLE","ENTRY_ERROR","REPORT_ERROR","INVALID_SOURCE","WITHDRAWN",
  "CANCELLED", "CONVERTED", "PAYMENT_FAILED", "TTL_EXPIRED",
  "EXPORT_STATUS", "EXPORT_DOWNLOAD", "PRIVACY_STATUS", "RETENTION_ASSESSMENT"] as const;
const relatedKinds = ["BRANCH", "MEMBERSHIP", "PROFILE_PROPOSAL", "INVITATION", "IMPORT_COMMIT", "STOCK_MOVEMENT"] as const;
type Related = { kind: typeof relatedKinds[number]; id: string };
const statuses = new Set(["OPEN","SECOND_COUNT","IN_REVIEW","NEEDS_RECOUNT","POSTED","ACTIVE", "ARCHIVED", "SUSPENDED", "DRAFT", "TERMINATED", "QUEUED", "PENDING", "ACCEPTED",
  "REJECTED", "PUBLISHED", "WITHDRAWN", "CANCELLED", "REVOKED", "FAILED_NEEDS_REVIEW", "FAILED_RETRYABLE",
  "PREPARING", "COMMITTED", "COMMITTED_WITH_EXCLUSIONS", "REVERSED", "RUNNING", "READY", "FAILED", "EXPIRED",
  "AWAITING_VERIFICATION", "AWAITING_POLICY", "RETENTION_HOLD", "CLOSED_NO_ACTION"]);
export type Value = string | boolean | number | null;
type Check = (value: Value) => boolean;
const identifier: Check = value => typeof value === "string" && uuid.test(value);
const flag: Check = value => typeof value === "boolean";
const validators = {
  version: (value: Value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0,
  status: (value: Value) => typeof value === "string" && statuses.has(value),
  isDefault: flag, hoursConfigured: flag, labelChanged: flag, expiresConfigured: flag,
  locationKind: (value: Value) => value === "WAREHOUSE" || value === "IN_STORE",
  role: (value: Value) => value === "CASHIER_SALES" || value === "BRANCH_MANAGER_STOCK",
  quantity: (value: Value) => typeof value === "string" && /^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,8})?$/.test(value),
  unit: (value: Value) => typeof value === "string" && /^[A-Z][A-Z0-9_-]{0,15}$/.test(value),
  movementKind: (value: Value) => typeof value === "string" && ["OPENING","REVERSAL","RECEIPT","ISSUE","ADJUSTMENT"].includes(value),
  holdState: (value: Value) => typeof value === "string" && ["ACTIVE","CONSUMED","RELEASED","EXPIRED"].includes(value),
  reservationSource: identifier,
  deadline: (value: Value) => typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
  primaryLocation: identifier, fulfillmentLocation: identifier, stockLocation: identifier,
};
type Field = keyof typeof validators;
export type Change = { field: Field; before: Value; after: Value };
type Rule = readonly [Category, string, string, readonly Field[], "branch" | "tenant" | "optional"];
const branchRule = ["SETTINGS", "BRANCH", "BRANCH",
  ["version", "status", "isDefault", "hoursConfigured", "labelChanged", "primaryLocation", "fulfillmentLocation"], "branch"] as const;
const locationRule = ["SETTINGS", "BRANCH", "LOCATION", ["version", "locationKind", "labelChanged"], "branch"] as const;
const registerRule = ["SETTINGS", "BRANCH", "REGISTER", ["version", "stockLocation", "labelChanged"], "branch"] as const;
const roleRule = ["ACCESS", "ROLE", "ROLE_ASSIGNMENT", ["version", "status", "role", "expiresConfigured"], "branch"] as const;
const profileRule = ["SETTINGS", "PROFILE", "PROFILE_PROPOSAL", ["status", "version"], "tenant"] as const;
const employeeRule = ["ACCESS", "EMPLOYEE", "EMPLOYEE", ["status", "version"], "tenant"] as const;
const importRule = ["INVENTORY", "IMPORT", "IMPORT_COMMIT", ["status", "version"], "optional"] as const;
const reservationRule = ["INVENTORY", "STOCK", "RESERVATION",
  ["holdState", "version", "quantity", "unit", "deadline", "reservationSource"], "branch"] as const;
const adjustmentRule = ["INVENTORY","STOCK","ADJUSTMENT",["status","version","quantity","unit"],"branch"] as const;
const stockRule = ["INVENTORY", "STOCK", "STOCK_MOVEMENT", ["quantity", "unit", "movementKind"], "branch"] as const;
const exportRule = ["AUDIT", "EXPORT", "AUDIT_EXPORT", [], "optional"] as const;
const reportRule = ["AUDIT", "REPORT", "REPORT_JOB", ["status"], "optional"] as const;
const reportDownloadRule = ["AUDIT", "REPORT", "REPORT_JOB", [], "optional"] as const;
const privacyRule = ["AUDIT", "PRIVACY", "PRIVACY_REQUEST", ["status", "version"], "tenant"] as const;
const monitorRule = ["INVENTORY","STOCK","STOCK_MONITOR",["version"],"branch"] as const;
const transferRule = ["INVENTORY","STOCK","STOCK_TRANSFER",["version"],"branch"] as const;
const countRule = ["INVENTORY","STOCK","STOCK_COUNT",["status","version"],"branch"] as const;
export const rules = {
  MONITOR_RETRY: ["INVENTORY","STOCK","STOCK_MONITOR",["version"],"tenant"],
  MONITOR_SET: monitorRule, MONITOR_CLEAR: monitorRule, MONITOR_LOW: monitorRule, MONITOR_NORMAL: monitorRule, MONITOR_DRIFT: monitorRule, MONITOR_ACKNOWLEDGE: monitorRule, MONITOR_RECHECK: monitorRule,
  TRANSFER_REQUEST: transferRule, TRANSFER_APPROVE: transferRule, TRANSFER_PICK: transferRule, TRANSFER_DISPATCH: transferRule, TRANSFER_RECEIVE: transferRule, TRANSFER_EXCEPTION: transferRule, TRANSFER_RESOLVE: transferRule, TRANSFER_CANCEL: transferRule,
  COUNT_START: countRule, COUNT_SUBMIT: countRule, COUNT_RECOUNT: countRule, COUNT_POST: countRule, COUNT_CANCEL: countRule,
  ADJUSTMENT_REQUESTED: adjustmentRule, ADJUSTMENT_POSTED: adjustmentRule, ADJUSTMENT_APPROVED: adjustmentRule,
  ADJUSTMENT_REJECTED: adjustmentRule, ADJUSTMENT_CANCELLED: adjustmentRule,
  PRICE_SAVED: ["SETTINGS", "PRICING", "PRICE", ["version"], "optional"],
  PRICE_OVERRIDDEN: ["SETTINGS", "PRICING", "PRICE_OVERRIDE", ["version"], "branch"],
  BRANCH_CREATED: branchRule, BRANCH_UPDATED: branchRule, BRANCH_REMOVED: branchRule, DEFAULT_CHANGED: branchRule,
  LOCATION_CREATED: locationRule, LOCATION_UPDATED: locationRule, LOCATION_REMOVED: locationRule,
  REGISTER_CREATED: registerRule, REGISTER_UPDATED: registerRule, REGISTER_REMOVED: registerRule,
  ROLE_GRANTED: roleRule, ROLE_REVOKED: roleRule,
  PROFILE_SUBMITTED: profileRule, PROFILE_PUBLISHED: profileRule, PROFILE_REJECTED: profileRule, PROFILE_WITHDRAWN: profileRule,
  WORKSPACE_ACTIVATED: ["SETTINGS", "ONBOARDING", "ONBOARDING", ["status", "version"], "tenant"],
  EMPLOYEE_CREATED: employeeRule, EMPLOYEE_INVITED: employeeRule, EMPLOYEE_INVITATION_REVOKED: employeeRule,
  EMPLOYEE_ACCEPTED: employeeRule, EMPLOYEE_OFFBOARDED: employeeRule,
  IMPORT_APPROVED: importRule, IMPORT_POSTED: importRule, IMPORT_REVERSED: importRule,
  IMPORT_CANCELLED: importRule, IMPORT_RETRIED: importRule, IMPORT_FAILED: importRule,
  HOLD_EXPIRY_RETRIED: reservationRule,
  STOCK_RESERVED: reservationRule, HOLD_RELEASED: reservationRule, HOLD_CONSUMED: reservationRule, HOLD_EXPIRED: reservationRule,
  STOCK_RECEIVED: stockRule, STOCK_ISSUED: stockRule, STOCK_CORRECTED: stockRule,
  STOCK_OPENED: stockRule, STOCK_REVERSED: stockRule,
  AUDIT_EXPORT_CREATED: exportRule, AUDIT_EXPORT_REDEEMED: exportRule,
  SUPPORT_HISTORY_READ: ["AUDIT", "SUPPORT", "SUPPORT_CASE", [], "branch"],
  REPORT_JOB_CHANGED: reportRule, REPORT_DOWNLOAD_ISSUED: reportDownloadRule, REPORT_DOWNLOAD_REDEEMED: reportDownloadRule,
  PRIVACY_REQUEST_CHANGED: privacyRule, PRIVACY_REQUEST_ASSESSED: privacyRule,
} satisfies Record<string, Rule>;
export type Action = keyof typeof rules;
export const isAction = (value: unknown): value is Action => typeof value === "string" && Object.hasOwn(rules, value);
const propertyNames = new Set(["tenantId", "branchId", "action", "resourceId", "sourceId", "sourceVersion", "ordinal",
  "requestId", "actor", "reason", "related", "changes"]);

export type MemberActor = { kind: "MEMBER"; memberId: string; userId: string };
type Actor = MemberActor | { kind: "SUPPORT"; operatorId: string; caseId: string } | { kind: "SYSTEM" };
export type AuditFact = {
  tenantId: string; branchId: string | null; action: Action; resourceId: string; sourceId?: string; sourceVersion: number; ordinal?: number;
  requestId: string; actor: Actor; reason: Reason; related?: Related; changes: Change[];
};
const invalid = () => new Error("Invalid audit fact");

export function safeChanges(action: Action, input: unknown): Change[] {
  if (!Array.isArray(input) || input.length > 12) throw invalid();
  const fields = new Set<string>(), allowed: readonly Field[] = rules[action][3];
  return input.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).length !== 3
        || !["field", "before", "after"].every(key => Object.hasOwn(item, key))) throw invalid();
    const { field, before, after } = item as Change;
    if (!allowed.includes(field) || fields.has(field)
        || (before !== null && !validators[field](before)) || (after !== null && !validators[field](after))) throw invalid();
    fields.add(field);
    return { field, before, after };
  }).sort((a, b) => a.field.localeCompare(b.field));
}

export function delta(field: Field, before: Value, after: Value): Change[] {
  return before === after ? [] : [{ field, before, after }];
}

export class AuditCapture {
  constructor(private readonly key: Buffer, private readonly enabled: (tenantId: string) => boolean) {}

  async rememberBranch(tx: Sql, tenant: string, branch: string) {
    await tx.query("INSERT INTO audit_branch_refs(tenant_id,branch_id) SELECT tenant_id,id FROM branches"
      + " WHERE tenant_id=$1 AND id=$2 ON CONFLICT DO NOTHING", [tenant, branch]);
    const { rows } = await tx.query("SELECT branch_id FROM audit_branch_refs WHERE tenant_id=$1 AND branch_id=$2", [tenant, branch]);
    return rows.length === 1;
  }

  async retainBranch(tx: Sql, tenant: string, branch: string) {
    if (this.enabled(tenant) && !await this.rememberBranch(tx, tenant, branch)) throw invalid();
  }

  async append(tx: Sql, fact: AuditFact, required = false) {
    if (!this.enabled(fact.tenantId)) {
      if (required) throw invalid();
      return;
    }
    if (Object.keys(fact).some(key => !propertyNames.has(key)) || !isAction(fact.action)
        || !uuid.test(fact.tenantId) || !uuid.test(fact.resourceId) || (fact.sourceId !== undefined && !uuid.test(fact.sourceId))
        || !Number.isInteger(fact.sourceVersion) || fact.sourceVersion < 1 || fact.sourceVersion > 2147483647
        || (fact.ordinal !== undefined && (!Number.isInteger(fact.ordinal) || fact.ordinal < 0 || fact.ordinal > 32767))
        || !reasons.includes(fact.reason) || typeof fact.requestId !== "string" || !fact.requestId || fact.requestId.length > 128) throw invalid();
    const [category, domain, resource, , routing] = rules[fact.action];
    if ((routing === "branch" && fact.branchId === null) || (routing === "tenant" && fact.branchId !== null)
        || (fact.branchId !== null && (!uuid.test(fact.branchId) || !await this.rememberBranch(tx, fact.tenantId, fact.branchId)))) throw invalid();
    if (fact.related && (Object.keys(fact.related).length !== 2 || !relatedKinds.includes(fact.related.kind) || !uuid.test(fact.related.id))) throw invalid();
    const actor = fact.actor;
    if (actor.kind === "MEMBER") {
      if (Object.keys(actor).length !== 3 || !uuid.test(actor.memberId) || !uuid.test(actor.userId)) throw invalid();
    } else if (actor.kind === "SUPPORT") {
      if (Object.keys(actor).length !== 3 || !uuid.test(actor.operatorId) || !uuid.test(actor.caseId)
          || !["SUPPORT_HISTORY_READ", "PRIVACY_REQUEST_ASSESSED"].includes(fact.action) || actor.caseId !== fact.resourceId) throw invalid();
    } else if (actor.kind !== "SYSTEM" || Object.keys(actor).length !== 1) throw invalid();
    const changes = safeChanges(fact.action, fact.changes);
    const sourceId = fact.sourceId ?? fact.resourceId, ordinal = fact.ordinal ?? 0;
    const requestId = uuid.test(fact.requestId) ? fact.requestId : mac(this.key, "audit-correlation", fact.tenantId, fact.requestId).toString("hex");
    const values = [fact.tenantId, fact.branchId, category, fact.action, resource, fact.resourceId, fact.related?.kind ?? null,
      fact.related?.id ?? null, actor.kind, actor.kind === "MEMBER" ? actor.memberId : null, actor.kind === "MEMBER" ? actor.userId : null,
      actor.kind === "SUPPORT" ? actor.operatorId : null, actor.kind === "SUPPORT" ? actor.caseId : null, fact.reason,
      requestId, JSON.stringify(changes), domain, sourceId, fact.sourceVersion, ordinal];
    const fingerprint = createHash("sha256").update(JSON.stringify(values)).digest("hex");
    const { rows } = await tx.query("INSERT INTO audit_logs(tenant_id,branch_id,category,action,resource_kind,resource_id,related_kind,related_id,"
      + "actor_kind,actor_member_id,actor_user_id,operator_ref,support_case_ref,reason_code,request_id,changes,source_domain,source_id,"
      + "source_version,source_ordinal,id,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)"
      + " ON CONFLICT(tenant_id,source_domain,source_id,source_version,source_ordinal) DO NOTHING RETURNING id",
    [...values, randomUUID(), fingerprint]);
    if (rows.length) return;
    const { rows: [prior] } = await tx.query<{ fingerprint: string }>("SELECT fingerprint FROM audit_logs WHERE tenant_id=$1"
      + " AND source_domain=$2 AND source_id=$3 AND source_version=$4 AND source_ordinal=$5",
    [fact.tenantId, domain, sourceId, fact.sourceVersion, ordinal]);
    if (prior?.fingerprint !== fingerprint) throw new Error("Audit source already bound to another change");
  }
}
