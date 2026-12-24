import assert from "node:assert/strict";
import { test } from "node:test";
import { barcodeQuery } from "../../apps/api/dist/catalog-products/model.js";

test("BC-02 compares one full label without numeric conversion or prefix matching", () => {
  assert.equal(barcodeQuery({code:"000123"}),"000123");
  assert.equal(barcodeQuery({code:"alt+7/Blue"}),"ALT+7/BLUE");
  const full = "a".repeat(48);
  assert.equal(barcodeQuery({code:full}),full.toUpperCase());
  for (const query of [{}, {code:""}, {code:1}, {code:["A","B"]}, {code:full+"a"},
    {code:"x y"}, {code:"x\ny"}, {code:"x",tenant:"other"}, {code:"ß"}]) {
    assert.throws(() => barcodeQuery(query), error => error.getStatus() === 400);
  }
});
