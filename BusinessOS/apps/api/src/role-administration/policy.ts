export const roleCodes = ["CASHIER_SALES", "BRANCH_MANAGER_STOCK"] as const;
export type RoleCode = typeof roleCodes[number];
export type LimitKind = "NONE" | "STOCK_QUANTITY";
export type Condition = "ACTIVE_REGISTER" | "ASSIGNED_SHIFT" | "DISTINCT_MAKER" | "APPROVAL_LIMIT";
export type Rule = {
  roleCode: RoleCode; roleRevision: number; resource: string; action: string; scope: "BRANCH";
  fieldProfile: string; conditions: Condition[]; limitKind: LimitKind;
};
export type EffectiveGrant = Rule & { branchId: string; maxApprovalQuantity: string | null; approvalUnitCode: string | null };
export type ObjectAttributes = Readonly<{
  tenantId: string; branchId: string; related?: readonly { tenantId: string; branchId: string }[];
  activeRegister?: boolean; shiftAssigneeId?: string; makerId?: string; quantity?: string; unitCode?: string;
}>;
export type PermissionRequest = Readonly<{
  resource: string; action: string; fields: readonly string[]; object: ObjectAttributes;
}>;

const profiles = {
  BRANCH_DIRECTORY: ["id", "code", "name", "status", "primaryLocationId", "fulfillmentOriginId", "isDefault", "operatingHours", "hoursTimezone", "version", "updatedAt"],
  REGISTER_SUMMARY: ["id", "code", "name", "stockLocationId", "version", "updatedAt"],
  SALES_SUMMARY: ["id", "branchId", "operationalStatus", "lineCount"],
  SALE_INPUT: ["registerId", "lines", "lines.productId", "lines.quantity"],
  STOCK_SUMMARY: ["id", "branchId", "unitCode", "quantity", "status"],
  STOCK_APPROVAL_INPUT: ["requestId", "version"],
} as const;
type Profile = keyof typeof profiles;
type ApprovedRule = readonly [string, string, Profile, readonly Condition[]];
const catalog: Readonly<Record<RoleCode, readonly ApprovedRule[]>> = {
  CASHIER_SALES: [
    ["branch", "read", "BRANCH_DIRECTORY", []],
    ["register", "read", "REGISTER_SUMMARY", []],
    ["sale", "read", "SALES_SUMMARY", ["ACTIVE_REGISTER"]],
    ["sale", "create", "SALE_INPUT", ["ACTIVE_REGISTER", "ASSIGNED_SHIFT"]],
  ],
  BRANCH_MANAGER_STOCK: [
    ["branch", "read", "BRANCH_DIRECTORY", []],
    ["stock", "read", "STOCK_SUMMARY", []],
    ["stock", "approve", "STOCK_APPROVAL_INPUT", ["DISTINCT_MAKER", "APPROVAL_LIMIT"]],
  ],
};

export function isRoleCode(value: unknown): value is RoleCode {
  return typeof value === "string" && Object.hasOwn(catalog, value);
}

export function reviewedRule(rule: Rule): boolean {
  if (!isRoleCode(rule.roleCode) || rule.roleRevision !== 1 || rule.scope !== "BRANCH") return false;
  return catalog[rule.roleCode].some(([resource, action, profile, conditions]) =>
    resource === rule.resource && action === rule.action && profile === rule.fieldProfile
    && conditions.length === rule.conditions.length && conditions.every((condition, i) => condition === rule.conditions[i])
    && rule.limitKind === (conditions.includes("APPROVAL_LIMIT") ? "STOCK_QUANTITY" : "NONE"));
}

export const approvalUnitPattern = /^[A-Z0-9][A-Z0-9_-]{0,31}(?![\s\S])/;
const decimal = /^(0|[1-9][0-9]{0,13})(?:\.([0-9]{1,6}))?(?![\s\S])/;

function scaledQuantity(value: string | null | undefined): bigint | undefined {
  const match = typeof value === "string" ? decimal.exec(value) : null;
  if (!match) return;
  const scaled = BigInt(match[1]!) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0"));
  return scaled > 0n ? scaled : undefined;
}

export function canonicalQuantity(input: string): string | undefined {
  const quantity = scaledQuantity(input);
  if (quantity === undefined) return;
  const fraction = (quantity % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return (quantity / 1_000_000n).toString() + (fraction ? "." + fraction : "");
}

export function permitsOperation(tenantId: string, actorId: string, grants: readonly EffectiveGrant[], request: PermissionRequest) {
  const { object, fields } = request;
  if (object.tenantId !== tenantId || !fields.length || object.related?.some(
    related => related.tenantId !== tenantId || related.branchId !== object.branchId,
  )) return false;
  return grants.some(grant => {
    if (!reviewedRule(grant) || grant.branchId !== object.branchId || grant.resource !== request.resource || grant.action !== request.action) return false;
    const fieldsAllowed: readonly string[] = profiles[grant.fieldProfile as Profile];
    if (!fields.every(field => fieldsAllowed.includes(field))) return false;
    return grant.conditions.every(condition => {
      switch (condition) {
        case "ACTIVE_REGISTER": return object.activeRegister === true;
        case "ASSIGNED_SHIFT": return object.shiftAssigneeId === actorId;
        case "DISTINCT_MAKER": return Boolean(object.makerId && object.makerId !== actorId);
        case "APPROVAL_LIMIT": {
          const quantity = scaledQuantity(object.quantity), maximum = scaledQuantity(grant.maxApprovalQuantity);
          return Boolean(grant.approvalUnitCode && object.unitCode === grant.approvalUnitCode
            && quantity !== undefined && maximum !== undefined && quantity <= maximum);
        }
      }
    });
  });
}
