import { Queue, Worker } from "bullmq";
import type { RedisOptions } from "ioredis";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { apiTelemetry } from "../observability.js";
import { mac, equal } from "../owner-auth/crypto.js";
import type { ImportService, PreviewClaim } from "./service.js";

type Message = { claim: PreviewClaim; proof: string };
const queueName = "import-preview";
const concurrency = 2;

export async function startImportWorker(
  service: Pick<ImportService, "expire" | "claim" | "process">, connection: RedisOptions, prefix: string, key: Buffer,
  purpose: "preview" | "commit" | "merchant-export" | "inventory-verification" | "reservation-expiry" | "reservation-verification" | "adjustment-verification" | "stock-sweep" | "monitor-verification" | "transfer-verification" | "count-verification" | "purchase-verification" | "receipt-verification" | "booking-verification" | "social-verification" | "quotation-verification" | "enquiry-verification" | "customer-verification" | "bill-verification" = "preview",
) {
  const selectedQueue = (purpose === "booking-verification" || purpose === "social-verification" || purpose === "quotation-verification" || purpose === "enquiry-verification" || purpose === "customer-verification" || purpose === "bill-verification" || purpose === "receipt-verification" || purpose === "purchase-verification" || purpose === "stock-sweep" || purpose === "monitor-verification" || purpose === "transfer-verification" || purpose === "count-verification" || purpose === "inventory-verification" || purpose === "adjustment-verification" || purpose.startsWith("reservation-")) ? purpose : purpose === "preview" ? queueName : purpose === "commit" ? "import-commit" : "merchant-export";
  const queue = new Queue<Message>(selectedQueue, { connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 }, prefix });
  const proof = (claim: PreviewClaim) => mac(key, "businessos", selectedQueue, prefix, claim.tenant, claim.job, String(claim.generation));
  const worker = new Worker<Message>(selectedQueue, async job => {
    const { claim, proof: supplied } = job.data ?? {};
    if (job.name !== purpose || !claim || typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied) || !equal(proof(claim), Buffer.from(supplied, "hex"))) {
      throw new Error("Invalid import work reference");
    }
    await service.process(claim);
  }, { connection, prefix, concurrency });
  // All jobs are rediscoverable from PostgreSQL. Avoid emitting broker data or file metadata.
  worker.on("error", () => undefined);
  queue.on("error", () => undefined);
  try {
    await Promise.all([worker.waitUntilReady(), queue.waitUntilReady()]);
  } catch (error) {
    await Promise.allSettled([worker.close(true), queue.close()]);
    throw error;
  }
  let closed = false;
  const polling = (async () => {
    while (!closed) {
      try {
        await service.expire();
        const { active = 0, waiting = 0 } = await queue.getJobCounts("active", "waiting");
        const room = Math.max(0, concurrency - active - waiting);
        for (const claim of room ? await service.claim(room) : []) {
          await queue.add(purpose, { claim, proof: proof(claim).toString("hex") }, { jobId: randomUUID(), removeOnComplete: true,
            removeOnFail: { count: 25 } });
        }
      } catch { apiTelemetry.signal((purpose === "booking-verification" || purpose === "social-verification" || purpose === "quotation-verification" || purpose === "enquiry-verification" || purpose === "customer-verification" || purpose === "bill-verification" || purpose === "receipt-verification" || purpose === "purchase-verification" || purpose === "stock-sweep" || purpose === "monitor-verification" || purpose === "transfer-verification" || purpose === "count-verification" || purpose === "inventory-verification" || purpose === "adjustment-verification" || purpose.startsWith("reservation-")) ? "outbox.dispatch" : purpose === "merchant-export" ? "merchant-export.dispatch" : "imports.dispatch", "error"); }
      if (!closed) await setTimeout(250);
    }
  })();
  return async () => {
    closed = true;
    try { await polling; await worker.close(); }
    finally { await queue.close(); }
  };
}
