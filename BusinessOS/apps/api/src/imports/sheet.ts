import { parse } from "csv-parse/sync";
import { SaxesParser } from "saxes";
import { fromBufferPromise } from "yauzl";
import { maxCell, maxColumns, maxRows } from "./input.js";
import type { Format } from "./input.js";

type Cell = { text: string; formula?: boolean };
export type SourceRow = { number: number; cells: Cell[] };
export type Sheet = { columns: string[]; rows: SourceRow[] };
export class SheetError extends Error {
  constructor(readonly code: string) { super(code); }
}
const fail = (code: string): never => { throw new SheetError(code); };
// Deliberately reject control characters outside normal spreadsheet whitespace.
// eslint-disable-next-line no-control-regex
const unsafeControl = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|\p{Cf}/u;
const suspiciousPrefix = /^[=+@-]|^[\t\r\n]/u;
export const formulaText = (value: string) => suspiciousPrefix.test(value.normalize("NFKC").replace(/^[ \p{Zs}\p{Cf}]*/u, ""));
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

export async function inspectSheet(bytes: Uint8Array, format: Format, signal: AbortSignal): Promise<Sheet> {
  try {
    const rows = format === "CSV" ? csv(bytes) : await workbook(bytes, signal);
    const [header, ...data] = rows;
    if (!header || !data.length) fail("EMPTY_FILE");
    const columns = header!.cells.map(cell => {
      const label = cell.text.trim();
      if (!label || label.length > 120 || cell.formula || formulaText(cell.text) || unsafeControl.test(label)) fail("INVALID_HEADER");
      return label;
    });
    if (!columns.length || columns.length > maxColumns || new Set(columns.map(label => label.normalize("NFKC").toLowerCase())).size !== columns.length) {
      fail("INVALID_HEADER");
    }
    if (format === "XLSX") {
      // Worksheets omit empty trailing cells. Only omitted cells within the header are filled.
      for (const row of data) while (row.cells.length < columns.length) row.cells.push({ text: "" });
    }
    return { columns, rows: data };
  } catch (error) {
    signal.throwIfAborted();
    throw error instanceof SheetError ? error : new SheetError("INVALID_FILE");
  }
}

function csv(bytes: Uint8Array): SourceRow[] {
  const value = decode(bytes);
  if (unsafeControl.test(value) || /^\s*[<{[]/.test(value)) fail("INVALID_FILE");
  let rowNumber = 0;
  const records = parse(value, {
    bom: true, max_record_size: 16384, relax_column_count: true, skip_empty_lines: true,
    on_record(cells: string[]) {
      rowNumber++;
      if (rowNumber > maxRows + 1 || cells.length > maxColumns || cells.some(cell => cell.length > maxCell)) fail("FILE_LIMIT");
      return cells;
    },
  });
  return records.map((cells, index) => ({ number: index + 1, cells: cells.map(text => ({ text })) }));
}

const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
const officeRel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const allowedParts = /^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|core|custom)\.xml|xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|styles\.xml|sharedStrings\.xml|theme\/theme[0-9]+\.xml|worksheets\/sheet[0-9]+\.xml))$/;
const maxInflated = 24 * 1024 * 1024;

async function workbook(bytes: Uint8Array, signal: AbortSignal) {
  const zip = await fromBufferPromise(Buffer.from(bytes), { lazyEntries: true, autoClose: false,
    strictFileNames: true, validateEntrySizes: true });
  const parts = new Map<string, string>();
  let inflated = 0;
  try {
    if (zip.entryCount > 128) fail("FILE_LIMIT");
    for await (const entry of zip.eachEntry()) {
      signal.throwIfAborted();
      if (entry.fileName.endsWith("/") && entry.uncompressedSize === 0
        && /^(?:_rels|docProps|xl|xl\/(?:_rels|theme|worksheets))\/$/.test(entry.fileName)) continue;
      if (parts.has(entry.fileName) || !allowedParts.test(entry.fileName) || (entry.generalPurposeBitFlag & 1)) fail("UNSUPPORTED_WORKBOOK");
      if (entry.uncompressedSize > maxInflated - inflated) fail("FILE_LIMIT");
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      for await (const piece of stream) {
        signal.throwIfAborted();
        const chunk = piece as Buffer;
        inflated += chunk.length;
        if (inflated > maxInflated) fail("FILE_LIMIT");
        chunks.push(chunk);
      }
      parts.set(entry.fileName, decode(Buffer.concat(chunks)));
    }
  } finally { zip.close(); }

  const sheets: string[] = [];
  const relationships = new Map<string, string>();
  xml(parts.get("_rels/.rels"), parser => {
    parser.on("opentag", tag => {
      if (tag.uri === packageRel && tag.local === "Relationship" && attr(tag, "TargetMode") === "External") fail("UNSUPPORTED_WORKBOOK");
    });
  });
  xml(parts.get("[Content_Types].xml"), parser => {
    parser.on("opentag", tag => {
      if (/macroEnabled|vbaProject|externalLink|oleObject/i.test(attr(tag, "ContentType"))) fail("UNSUPPORTED_WORKBOOK");
    });
  });
  xml(parts.get("xl/workbook.xml"), parser => {
    parser.on("opentag", tag => {
      if (tag.uri === ns && tag.local === "sheet") {
        if (attr(tag, "state") && attr(tag, "state") !== "visible") fail("UNSUPPORTED_WORKBOOK");
        sheets.push(Object.values(tag.attributes).find(attribute => attribute.uri === officeRel && attribute.local === "id")?.value ?? "");
      }
    });
  });
  xml(parts.get("xl/_rels/workbook.xml.rels"), parser => {
    parser.on("opentag", tag => {
      if (tag.uri !== packageRel || tag.local !== "Relationship") return;
      if (attr(tag, "TargetMode") === "External") fail("UNSUPPORTED_WORKBOOK");
      if (attr(tag, "Type") !== officeRel + "/worksheet") return;
      const key = attr(tag, "Id"), target = attr(tag, "Target").replace(/^\/xl\//, "");
      if (!key || relationships.has(key) || !/^worksheets\/sheet[0-9]+\.xml$/.test(target)) fail("UNSUPPORTED_WORKBOOK");
      relationships.set(key, "xl/" + target);
    });
  });
  if (sheets.length !== 1 || relationships.size !== 1) fail("UNSUPPORTED_WORKBOOK");
  const sheet = relationships.get(sheets[0]!);
  if (!sheet) fail("UNSUPPORTED_WORKBOOK");
  const shared = parts.has("xl/sharedStrings.xml") ? sharedStrings(parts.get("xl/sharedStrings.xml")) : [];
  return sheetRows(parts.get(sheet!), shared);
}

type Parser = SaxesParser<{ xmlns: true }>;
function attr(tag: { attributes: Record<string, { value: string }> }, name: string) {
  return tag.attributes[name]?.value ?? "";
}
function xml(content: string | undefined, setup: (parser: Parser) => void) {
  if (content === undefined) fail("INVALID_FILE");
  const parser = new SaxesParser({ xmlns: true } as const);
  parser.on("doctype", () => fail("UNSUPPORTED_WORKBOOK"));
  parser.on("error", () => fail("INVALID_FILE"));
  setup(parser);
  parser.write(content!).close();
}
function sharedStrings(content: string | undefined) {
  const items: string[] = [];
  let value = "", text = false, item = false;
  xml(content, parser => {
    parser.on("opentag", tag => {
      if (tag.uri !== ns) return;
      if (tag.local === "si") { value = ""; item = true; }
      if (tag.local === "t" && item) text = true;
    });
    parser.on("text", part => { if (text) value += part; });
    parser.on("cdata", part => { if (text) value += part; });
    parser.on("closetag", tag => {
      if (tag.uri !== ns) return;
      if (tag.local === "t") text = false;
      if (tag.local === "si") {
        item = false;
        if (items.length >= maxRows * maxColumns || value.length > maxCell) fail("FILE_LIMIT");
        items.push(value);
      }
    });
  });
  return items;
}
function sheetRows(content: string | undefined, shared: string[]) {
  const rows: SourceRow[] = [];
  let cells: Cell[] | undefined, number = 0, lastNumber = 0, column = -1;
  let value = "", type = "", formula = false, reading = false;
  xml(content, parser => {
    parser.on("opentag", tag => {
      if (tag.uri !== ns) return;
      if (tag.local === "row") {
        number = Number(attr(tag, "r"));
        if (cells || !Number.isInteger(number) || number <= lastNumber || number > maxRows + 1) fail("FILE_LIMIT");
        lastNumber = number; cells = []; column = -1;
      }
      if (tag.local === "c" && cells) {
        const index = /^([A-Z]{1,2})([1-9][0-9]*)$/.exec(attr(tag, "r"));
        if (!index || Number(index[2]) !== number) fail("INVALID_FILE");
        const next = [...index![1]!].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        if (next <= column || next >= maxColumns) fail("FILE_LIMIT");
        while (cells.length < next) cells.push({ text: "" });
        column = next; value = ""; type = attr(tag, "t"); formula = false;
        if (!["", "n", "inlineStr", "s", "str", "b", "d"].includes(type)) fail("UNSUPPORTED_WORKBOOK");
      }
      if (cells && column >= cells.length && tag.local === "f") formula = true;
      if (cells && column >= cells.length && (tag.local === "v" || tag.local === "t")) reading = true;
    });
    parser.on("text", part => { if (reading) value += part; });
    parser.on("cdata", part => { if (reading) value += part; });
    parser.on("closetag", tag => {
      if (tag.uri !== ns) return;
      if (tag.local === "v" || tag.local === "t") reading = false;
      if (tag.local === "c" && cells) {
        if (column !== cells.length) fail("INVALID_FILE");
        if (type === "s") {
          if (!/^[0-9]{1,6}$/.test(value) || shared[Number(value)] === undefined) fail("INVALID_FILE");
          value = shared[Number(value)]!;
        }
        if (value.length > maxCell || unsafeControl.test(value)) fail("FILE_LIMIT");
        cells.push({ text: value, formula });
      }
      if (tag.local === "row" && cells) {
        if (cells.some(cell => cell.text || cell.formula)) rows.push({ number, cells });
        cells = undefined;
      }
    });
  });
  return rows;
}
