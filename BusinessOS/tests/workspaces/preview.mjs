// Local review only. All sessions, workers and data live in the disposable browser fixture.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { withConnectedWorkspace } from "./connected-fixture.mjs";
import { withImportWorker } from "../imports/fixtures.mjs";
import { startImportWorker } from "../../apps/api/dist/imports/worker.js";
import { ImportCommitService } from "../../apps/api/dist/import-commit/service.js";
import { MerchantReports } from "../../apps/api/dist/merchant-export/reports.js";
import { StockSweep, startStockSweep } from "../../apps/api/dist/inventory/stock-sweep.js";
import { ReservationExpiry, startExpiry } from "../../apps/api/dist/inventory/reservation-expiry.js";
import { MonitorVerification, startMonitorVerification } from "../../apps/api/dist/inventory/verification.js";

const smoke = process.argv.includes("--smoke");
if (process.platform === "win32") {
  const openssl = join(process.env.ProgramFiles ?? "C:/Program Files", "Git/usr/bin/openssl.exe");
  if (existsSync(openssl)) process.env.M0202_OPENSSL ??= openssl;
}
if (!process.env.M0202_PLAYWRIGHT_MODULE) {
  try {
    const { fileURLToPath } = await import("node:url");
    process.env.M0202_PLAYWRIGHT_MODULE = fileURLToPath(import.meta.resolve("playwright"));
  } catch {
    throw new Error("Set M0202_PLAYWRIGHT_MODULE to the installed Playwright index.mjs before starting preview.");
  }
}

await withConnectedWorkspace({ skip(reason) { throw new Error(reason); } }, !smoke, async ({ fixture, page }) => {
  const { app } = fixture;
  await withImportWorker(app, async (_, connection) => {
    const stop = [];
    const prefix = "preview-" + randomUUID(), key = randomBytes(32);
    try {
      stop.push(await startImportWorker(app.get(ImportCommitService), connection, prefix, key, "commit"));
      stop.push(await startImportWorker(app.get(MerchantReports), connection, prefix, key, "merchant-export"));
      stop.push(await startExpiry(app.get(ReservationExpiry), connection, prefix, key));
      stop.push(await startStockSweep(app.get(StockSweep), connection, prefix, key));
      stop.push(await startMonitorVerification(app.get(MonitorVerification), connection, prefix, key));
      await page.getByRole("region", {name:"Current workspace"}).getByRole("heading",{name:"Tenant A"}).waitFor();
      if (smoke) {
        await page.getByRole("link", { name: /Review low stock/ }).click();
        await page.getByText(/Last full check/).waitFor();
        process.stdout.write("Connected preview and scheduled check passed.\n");
      } else {
        process.stdout.write("Disposable Tenant A preview ready. Close the workspace tab to stop.\n");
        await page.waitForEvent("close", { timeout: 0 });
      }
    } finally {
      await Promise.all(stop.map(close => close()));
    }
  });
});
