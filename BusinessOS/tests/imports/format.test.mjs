import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { inspectSheet } from "../../apps/api/dist/imports/sheet.js";
import { csvLine, validateRows } from "../../apps/api/dist/imports/validation.js";
import { authority, workbook } from "./fixtures.mjs";

const mapping = sheet => sheet.columns.map((field, columnIndex) => ({ field, columnIndex }));

test("M027-01: quoted CSV and minor amounts stay exact", async () => {
  const file = Buffer.from('\ufeffsku,name,unitPrice,currency,unit\r\nA,"Fixture, one",12.03,USD,EA\r\nB,Fixture,12.003,USD,EA');
  const sheet = await inspectSheet(file, "CSV", globalThis.AbortSignal.timeout(3000));
  const rows = validateRows("PRODUCTS", sheet, mapping(sheet), authority());
  assert.equal(rows[0].values.name, "Fixture, one");
  assert.equal(rows[0].values.unitPriceMinor, "1203");
  assert.equal(rows[1].issues[0].code, "INVALID_AMOUNT");
});

test("M027-02: sparse XLSX fields, corrupt packages, and safe CSV output", async () => {
  const signal = globalThis.AbortSignal.timeout(3000);
  const sheet = await inspectSheet(workbook([["name", "phone", "reference"], ["Sample", "+12025550123"]]), "XLSX", signal);
  assert.equal(validateRows("CUSTOMERS", sheet, mapping(sheet), authority())[0].status, "ACCEPTED");
  await assert.rejects(inspectSheet(Buffer.from("invalid workbook"), "XLSX", signal), { code: "INVALID_FILE" });
  assert.equal(csvLine(["name", " =1+1", 'A"B']), `"name","' =1+1","A""B"\r\n`);
});
