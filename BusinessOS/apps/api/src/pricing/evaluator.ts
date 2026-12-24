import { ForbiddenException } from "@nestjs/common";
import { reject } from "../catalog-products/model.js";
import { max } from "./input.js";
import type { Adjustment, preview } from "./input.js";

export type Authority = {
  edit: boolean; readCost: boolean; writeCost: boolean; channels: readonly string[];
  branches: readonly string[]; discountBps?: number; overrideBps?: number;
};
export type PricingFixture = {
  key: Buffer;
  authorize: (tenant: string, membership: string, policy: string) => Authority | undefined;
  quantityScale: (tenant: string, variant: string) => number | undefined;
  tax?: (tenant: string, treatment: string, display: string, amount: bigint) => bigint | undefined;
};
export type Policy = { version: number; currency: string; exponent: number; authority: string; treatment: string | null };
export type Selected = {
  variantId: string; priceId: string; revision: number; sourceScope: string; saleMinor: string;
  taxDisplay: string; policyVersion: number; costId: string | null; productVersion: number;
};
export type Input = ReturnType<typeof preview>;
export type Replacement = { variantId: string; replacementMinor: string };

function checked(value: bigint) {
  if (value < 0n || value > max) reject("amount", "The calculated amount is outside the supported range.");
  return value;
}

export function halfEven(numerator: bigint, denominator: bigint) {
  const whole = numerator / denominator, twice = (numerator % denominator) * 2n;
  return whole + (twice > denominator || (twice === denominator && whole % 2n === 1n) ? 1n : 0n);
}

function cap(limit?: number) {
  if (!limit || !Number.isInteger(limit) || limit < 1 || limit > 10000) throw new ForbiddenException();
  return BigInt(limit);
}

function discount(base: bigint, request?: Adjustment, limit?: number) {
  if (!request) return 0n;
  const bound = cap(limit);
  if ("basisPoints" in request && BigInt(request.basisPoints) > bound) throw new ForbiddenException();
  const value = "amountMinor" in request ? BigInt(request.amountMinor) : halfEven(base * BigInt(request.basisPoints), 10000n);
  if (!base || !value || value > base) reject("discount", "Apply a positive discount within the eligible amount.");
  if (value * 10000n > bound * base) throw new ForbiddenException();
  return value;
}

export function allocate(lines: { id: string; amount: bigint }[], amount: bigint) {
  const total = lines.reduce((sum, line) => sum + line.amount, 0n);
  if (!total || amount > total) reject("discount", "Check the eligible subtotal.");
  const shares = lines.map(line => line.amount * amount / total);
  let rest = amount - shares.reduce((sum, share) => sum + share, 0n);
  const order = lines.map((line, index) => ({ index, id: line.id, remainder: line.amount * amount % total }));
  order.sort((a, b) => a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1);
  for (const line of order) {
    if (!rest) break;
    shares[line.index] = shares[line.index]! + 1n;
    rest--;
  }
  return shares;
}

export function evaluate(tenant: string, fixture: PricingFixture, policy: Policy, authority: Authority,
  input: Input, prices: Selected[], replacement?: Replacement) {
  const extended = input.lines.map(({ variantId, quantity }) => {
    const price = prices.find(item => item.variantId === variantId);
    if (!price || price.policyVersion !== policy.version) reject("price", "Review the price under the current monetary policy.");
    const scale = fixture.quantityScale(tenant, variantId);
    const decimals = quantity.split(".")[1]?.length ?? 0;
    if (scale === undefined || !Number.isInteger(scale) || scale < decimals || scale > 6) reject("quantity", "Check the unit precision.");
    let unit = BigInt(price.saleMinor);
    if (replacement?.variantId === variantId) {
      const next = BigInt(replacement.replacementMinor);
      const change = next > unit ? next - unit : unit - next;
      if (!change || change * 10000n > unit * cap(authority.overrideBps)) throw new ForbiddenException();
      unit = next;
    }
    const amount = checked(halfEven(unit * BigInt(quantity.replace(".", "")), 10n ** BigInt(decimals)));
    return { id: variantId, price, quantity, unit, amount };
  });
  const subtotal = checked(extended.reduce((sum, item) => sum + item.amount, 0n));
  const shares = input.orderDiscount
    ? allocate(extended, discount(subtotal, input.orderDiscount, authority.discountBps))
    : extended.map((item, index) => discount(item.amount, input.lines[index]!.discount, authority.discountBps));
  let taxTotal = 0n, payableTotal = 0n, complete = true;
  const lines = extended.map(({ price, quantity, unit, amount }, index) => {
    const deduction = shares[index]!;
    const discounted = checked(amount - deduction);
    const { variantId, priceId, revision, sourceScope, taxDisplay } = price;
    const tax = policy.treatment && taxDisplay !== "UNCONFIGURED"
      ? fixture.tax?.(tenant, policy.treatment, taxDisplay, discounted) : undefined;
    const inclusive = taxDisplay === "INCLUSIVE";
    if (tax !== undefined && (typeof tax !== "bigint" || tax < 0n || (inclusive && tax > discounted))) {
      reject("tax", "Tax treatment is unavailable.");
    }
    const payable = tax === undefined ? null : checked(inclusive ? discounted : discounted + tax);
    if (tax === undefined) complete = false;
    else { taxTotal = checked(taxTotal + tax); payableTotal = checked(payableTotal + payable!); }
    return { variantId, priceId, revision, sourceScope, taxDisplay, quantity, unitMinor: String(unit),
      discountMinor: String(deduction), subtotalMinor: String(discounted), taxMinor: tax?.toString() ?? null,
      payableMinor: payable?.toString() ?? null };
  });
  const totalDiscount = shares.reduce((sum, value) => sum + value, 0n);
  return { currency: policy.currency, exponent: policy.exponent, policyVersion: policy.version, lines,
    subtotalMinor: String(subtotal - totalDiscount), discountMinor: String(totalDiscount),
    taxMinor: complete ? String(taxTotal) : null, payableMinor: complete ? String(payableTotal) : null,
    taxStatus: complete ? "FIXTURE" : "UNAVAILABLE" };
}
