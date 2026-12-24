import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { allocate, evaluate, halfEven } from "../../apps/api/dist/pricing/evaluator.js";
import { preview, schedule } from "../../apps/api/dist/pricing/input.js";
import { price, setup } from "./fixture.mjs";

test("PRC01 exact ratios, half-even ties, bounds and allocation conservation", () => {
  assert.equal(halfEven(5n, 2n), 2n);
  assert.equal(halfEven(7n, 2n), 4n);
  assert.equal(halfEven(90071992547409931n, 10n), 9007199254740993n);
  assert.deepEqual(allocate([{ id: "b", amount: 10n }, { id: "a", amount: 10n }], 1n), [0n, 1n]);
  for (let amount = 1n; amount <= 111n; amount++) {
    const lines = [1n,10n,100n].map((base, i) => ({ id: String(i), amount: base }));
    const shares = allocate(lines, amount);
    assert.equal(shares.reduce((a,b) => a + b), amount);
    assert.ok(shares.every((value,i) => value >= 0n && value <= lines[i].amount));
  }
  for (const saleMinor of ["-1","2.00",1,"9223372036854775808"]) assert.throws(() => schedule({ ...price, saleMinor }));
  assert.throws(() => schedule({ ...price, validFrom: "2026-02-30T00:00:00Z" }));
});

test("PRC01 configurable exponent, precision, nonstacking, cap after rounding, no implied tax", () => {
  const { pricing } = setup();
  const tenant = randomUUID(), variantId = randomUUID();
  const base = { branchId: randomUUID(), channelCode: "DIRECT", lines: [{ variantId, quantity: "0.5" }] };
  const row = { variantId, saleMinor: "501", policyVersion: 2, taxDisplay: "EXCLUSIVE" };
  const caps = { discountBps: 1000 };
  for (const exponent of [0,2,3]) {
    const policy = { currency: ["JPY",null,"USD","KWD"][exponent], exponent, version: 2, treatment: null };
    const result = evaluate(tenant, pricing, policy, caps, preview(base), [row]);
    assert.equal(result.exponent, exponent);
    assert.equal(result.subtotalMinor, "250");
    assert.equal(result.payableMinor, null);
    assert.equal(result.taxMinor, null);
    const configured = { ...policy, treatment: "sample" };
    assert.equal(evaluate(tenant, pricing, configured, caps, preview(base), [row]).payableMinor, "252");
    assert.equal(evaluate(tenant, pricing, configured, caps, preview(base), [{ ...row, taxDisplay: "INCLUSIVE" }]).payableMinor, "250");
    const order = preview({ ...base, orderDiscount: { basisPoints: 1000 } });
    assert.throws(() => evaluate(tenant, pricing, policy, caps, order, [{ ...row, saleMinor: "12" }]));
    assert.throws(() => evaluate(tenant, pricing, policy, {}, order, [row]));
    assert.throws(() => evaluate(tenant, pricing, policy, caps, preview({ ...base, lines: [{ variantId, quantity: "2" }] }),
      [{ ...row, saleMinor: "9223372036854775807" }]));
  }
  assert.throws(() => preview({ ...base, lines: [...base.lines,...base.lines] }));
  assert.throws(() => preview({ ...base, orderDiscount: { amountMinor: "2" }, lines: [{ ...base.lines[0], discount: { basisPoints: 50 } }] }));
});
