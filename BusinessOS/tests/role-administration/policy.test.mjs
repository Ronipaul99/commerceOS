import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalQuantity, permitsOperation, reviewedRule } from "../../apps/api/dist/role-administration/policy.js";

const approval = {
  roleCode: "BRANCH_MANAGER_STOCK", roleRevision: 1, resource: "stock", action: "approve", scope: "BRANCH",
  branchId: "branch-a2", fieldProfile: "STOCK_APPROVAL_INPUT", conditions: ["DISTINCT_MAKER", "APPROVAL_LIMIT"],
  limitKind: "STOCK_QUANTITY", maxApprovalQuantity: "99999999999999.000001", approvalUnitCode: "FIXTURE_UNIT",
};
const request = {
  resource: "stock", action: "approve", fields: ["requestId", "version"],
  object: { tenantId: "tenant-a", branchId: "branch-a2", makerId: "maker", quantity: "99999999999999.000001",
    unitCode: "FIXTURE_UNIT" },
};

test("exact approval quantity at the highest supported scale", () => {
  assert.equal(canonicalQuantity("00.100000"), undefined);
  assert.equal(canonicalQuantity("0.100000"), "0.1");
  assert.equal(canonicalQuantity("99999999999999.999999"), "99999999999999.999999");
  assert.equal(canonicalQuantity("1.0000001"), undefined);
  assert.equal(canonicalQuantity("0.000000"), undefined);
  assert.equal(permitsOperation("tenant-a", "checker", [approval], request), true);
  assert.equal(permitsOperation("tenant-a", "checker", [approval], {
    ...request, object: { ...request.object, quantity: "99999999999999.000002" },
  }), false);
});

test("a catalog row cannot weaken reviewed conditions or expand field scope", () => {
  assert.equal(reviewedRule({ ...approval, conditions: ["APPROVAL_LIMIT"] }), false);
  assert.equal(reviewedRule({ ...approval, roleRevision: 2 }), false);
  assert.equal(reviewedRule({ ...approval, scope: "TENANT" }), false);
  assert.equal(permitsOperation("tenant-a", "maker", [approval], request), false);
  assert.equal(permitsOperation("tenant-a", "checker", [approval], { ...request, fields: ["unitCostMinor"] }), false);
});
