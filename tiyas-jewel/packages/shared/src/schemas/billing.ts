import { z } from "zod";
import { receiptGstinSchema } from "./checkout.js";

const billingDetails = z.object({
  businessName: z
    .string()
    .trim()
    .min(1, "Enter the registered business name.")
    .max(120),
  registeredAddress: z
    .string()
    .trim()
    .min(1, "Enter the registered billing address.")
    .max(400),
  gstin: receiptGstinSchema,
  phone: z.string().trim().max(30),
  email: z
    .string()
    .trim()
    .pipe(z.union([z.literal(""), z.email().max(254)])),
});

export const billingProfileInputSchema = billingDetails
  .extend({
    phone: billingDetails.shape.phone.default(""),
    email: billingDetails.shape.email.default(""),
    version: z.number().int().min(0).max(2147483646),
  })
  .strict();

export const billingProfileResponseSchema = z.object({
  data: billingDetails
    .extend({ version: z.number().int().positive() })
    .nullable(),
});

export type BillingProfileInput = z.infer<typeof billingProfileInputSchema>;
export type BillingProfile = NonNullable<
  z.infer<typeof billingProfileResponseSchema>["data"]
>;
