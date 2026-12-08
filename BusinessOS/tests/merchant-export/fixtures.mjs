import { randomBytes, randomUUID } from "node:crypto";
import { MerchantReports } from "../../apps/api/dist/merchant-export/reports.js";
import { startImportWorker } from "../../apps/api/dist/imports/worker.js";
import { auditFixture } from "../audit-history/fixtures.mjs";
import { createPreview, review } from "../import-commit/fixtures.mjs";
import { until, withImportWorker } from "../imports/fixtures.mjs";

export function merchantFixture() {
  const fixture = auditFixture();
  const reviews = new Map(), denied = new Set(), notices = new Set();
  fixture.options.merchantExportPolicy = {
    exportAllowed: tenant => fixture.tenants.has(tenant) && !denied.has(tenant),
    customerNames: tenant => notices.has(tenant),
    privacyAllowed: tenant => fixture.tenants.has(tenant),
    assess: async (_tx, operator, tenant, request) => reviews.get([operator, tenant, request].join(":")),
    artifactKey: randomBytes(32), proofKey: randomBytes(32),
  };
  return { ...fixture, reviews, denied, notices };
}

export function withMerchantWorker(app, body) {
  return withImportWorker(app, async (_service, connection) => {
    const stop = await startImportWorker(app.get(MerchantReports), connection, "m0211-" + randomUUID(), randomBytes(32), "merchant-export");
    try { return await body(); }
    finally { await stop(); }
  });
}

export async function postFixture(send, rows, columns, kind, branchId) {
  const preview = await createPreview(send, rows, columns, kind, branchId);
  const accepted = await review(send, preview);
  const { body } = await send("post", accepted.path, accepted.request).expect(202);
  return until(() => send("get", "import-commits/" + body.commitId), ["COMMITTED", "FAILED_RETRYABLE", "FAILED_NEEDS_REVIEW"]);
}
