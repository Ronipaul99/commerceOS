import { marketCurrency } from "../../apps/api/dist/market-currency.js";
import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { URL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { crc32 } from "node:zlib";
import { seal, unseal } from "../../apps/api/dist/owner-auth/crypto.js";
import { ImportService } from "../../apps/api/dist/imports/service.js";
import { startImportWorker } from "../../apps/api/dist/imports/worker.js";

const requireDatabase = createRequire(new URL("../../packages/database/package.json", import.meta.url));
const requirePostgresFixture = createRequire(requireDatabase.resolve("@testcontainers/postgresql"));
const requireApi = createRequire(new URL("../../apps/api/package.json", import.meta.url));
export const supertest = requireApi("supertest");

export function importFixture() {
  const authorities = new Map(), blobs = new Map(), storageKey = randomBytes(32);
  const settings = { scanner: "clean" };
  const importPolicy = {
    entitled: tenant => authorities.has(tenant),
    storage: {
      async putIfAbsent(key, bytes) { if (!blobs.has(key)) blobs.set(key, seal(storageKey, key, Buffer.from(bytes).toString("base64"))); },
      async read(key, limit) {
        const value = blobs.get(key);
        if (!value) return;
        const bytes = Buffer.from(unseal(storageKey, key, value), "base64");
        if (bytes.length <= limit) return bytes;
      },
      async remove(key) { blobs.delete(key); },
    },
    scan: async () => settings.scanner,
    readAuthority: async (_tx, scope) => {
      const authority = authorities.get(scope.tenantId);
      if (!authority) return;
      return { ...authority, locations: authority.branchLocations.get(scope.branchId) ?? new Set() };
    },
  };
  return { authorities, blobs, settings, options: { importPolicy, branchPolicy: async () => ({ canManage: true, branchIds: [] }) } };
}

export function authority(data = {}) {
  return { skus: new Set(["EXISTING"]), skuQuantityScales: new Map([["EXISTING", 2]]), contactReferences: new Set(["CONTACT"]),
    units: new Map([["EA", 0]]), branchLocations: new Map(), currency: marketCurrency, ...data };
}

export async function withImportWorker(app, run) {
  const { GenericContainer, Wait } = requirePostgresFixture("testcontainers");
  const redis = await new GenericContainer("redis:7.4.8-alpine").withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/)).withStartupTimeout(60_000).start();
  try {
    if (!["localhost", "127.0.0.1"].includes(redis.getHost())) throw new Error("Use a local Redis fixture.");
    const connection = { host: "127.0.0.1", port: redis.getMappedPort(6379), maxRetriesPerRequest: null };
    const service = app.get(ImportService);
    const stop = await startImportWorker(service, connection, "m0207-" + randomUUID(), randomBytes(32));
    try { return await run(service, connection); }
    finally { await stop(); }
  } finally { await redis.stop(); }
}

export async function until(read, states) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const response = await read();
    if (states.includes(response.body.status)) return response.body;
    if (response.status !== 200) throw new Error("Import status returned " + response.status);
    await setTimeout(100);
  }
  throw new Error("Timed out waiting for " + states.join(", "));
}

function zip(files) {
  const local = [], directory = [];
  let offset = 0;
  for (const [path, value] of Object.entries(files)) {
    const name = Buffer.from(path), bytes = Buffer.from(value);
    const head = Buffer.alloc(30), entry = Buffer.alloc(46), crc = crc32(bytes);
    head.writeUInt32LE(0x04034b50); head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(bytes.length, 18); head.writeUInt32LE(bytes.length, 22);
    head.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(bytes.length, 20); entry.writeUInt32LE(bytes.length, 24);
    entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    local.push(head, name, bytes); directory.push(entry, name); offset += head.length + name.length + bytes.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, central, end]);
}

export function workbook(rows, formula = false) {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const sheet = rows.map((row, i) => '<row r="' + (i + 1) + '">' + row.map((value, j) => {
    const cell = '<c r="' + String.fromCharCode(65 + j) + (i + 1) + '"';
    return formula && i === 1 && j === 1 ? cell + '><f>1+1</f><v>2</v></c>'
      : cell + ' t="inlineStr"><is><t>' + value.replaceAll("&", "&amp;").replaceAll("<", "&lt;") + '</t></is></c>';
  }).join("") + '</row>').join("");
  return zip({
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": '<Relationships xmlns="' + rels + '"><Relationship Id="rId1" Type="' + rel
      + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": '<workbook xmlns="' + ns + '" xmlns:r="' + rel + '"><sheets><sheet name="Input" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships xmlns="' + rels + '"><Relationship Id="rId1" Type="' + rel
      + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": '<worksheet xmlns="' + ns + '"><sheetData>' + sheet + '</sheetData></worksheet>',
  });
}
