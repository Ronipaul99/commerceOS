import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { aliasInput } from "../../apps/api/dist/catalog-products/model.js";

test("BC-01 alternate labels retain leading zeros and normalize retry order", () => {
  const variantId = randomUUID();
  const request = { variantId, aliases: [" Z-9 ", "001", "01"] };
  assert.deepEqual(aliasInput(request), { variantId, aliases: ["001", "01", "Z-9"] });
  assert.deepEqual(aliasInput(request), aliasInput({ variantId, aliases: ["001", "01", "Z-9"] }));
  assert.deepEqual(aliasInput({variantId,aliases:[]}), {variantId,aliases:[]});
});

test("BC-01 rejects malformed, duplicate, internal and mass-assigned alternate labels", () => {
  const variantId = randomUUID();
  for (const aliases of [["A","a"], ["a b"], ["amv-001"], ["A\nB"], [123], ["x".repeat(49)], Array.from({length:9},(_,i)=>String(i))]) {
    assert.throws(() => aliasInput({ variantId, aliases }), e => e.getStatus() === 422);
  }
  assert.throws(() => aliasInput({ variantId, aliases: [], tenantId: randomUUID() }), e => e.getStatus() === 422);
});
