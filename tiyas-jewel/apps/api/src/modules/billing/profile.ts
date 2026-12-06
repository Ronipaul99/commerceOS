import type { BillingProfileInput } from "@tiyas/shared";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { AdminError } from "../admin/errors.js";

const where = { id: 1 };
const select = {
  businessName: true,
  registeredAddress: true,
  gstin: true,
  phone: true,
  email: true,
  version: true,
} as const;

type BillingDatabase = Pick<Prisma.TransactionClient, "billingProfile">;

export function getBillingProfile(db: BillingDatabase) {
  return db.billingProfile.findUnique({ where, select });
}

export async function billingConfigured(db: BillingDatabase) {
  return Boolean(
    await db.billingProfile.findUnique({ where, select: { id: true } }),
  );
}

export function saveBillingProfile(
  db: PrismaClient,
  { version, ...details }: BillingProfileInput,
) {
  return db.$transaction(async (tx) => {
    const result =
      version === 0
        ? await tx.billingProfile.createMany({
            data: { ...where, ...details },
            skipDuplicates: true,
          })
        : await tx.billingProfile.updateMany({
            where: { ...where, version },
            data: { ...details, version: { increment: 1 } },
          });
    if (result.count !== 1)
      throw new AdminError(
        "STALE_BILLING_PROFILE",
        "Billing details changed. Reload the page before saving.",
        409,
      );
    return tx.billingProfile.findUniqueOrThrow({ where, select });
  });
}
