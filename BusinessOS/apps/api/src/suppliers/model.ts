import { ConflictException, UnprocessableEntityException } from "@nestjs/common";
import { invalid, PaginationPipe } from "../http/contract.js";
import { uuid } from "../owner-auth/crypto.js";

export type SupplierStatus = "ACTIVE" | "ARCHIVED";
export type Summary = {
  id: string; name: string; code: string; paymentTerms: string; leadTimeDays: number | null;
  branchIds: string[]; version: number; status: SupplierStatus;
};
export type PrivateFields = {
  taxId: string; notes: string; bankLast4: string; contacts: { name: string; email: string; phone: string }[];
};
export function conflict(code: string, message: string): never {
  throw new ConflictException({ code, message });
}
function reject(field: string): never {
  throw new UnprocessableEntityException({ code: "VALIDATION_FAILED", message: "Check the supplier information.", details: { field } });
}
export function id(value: unknown) {
  if (typeof value !== "string" || !uuid.test(value)) invalid("id");
  return value;
}
function record(value: unknown, fields: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(field => !fields.includes(field))) invalid("body");
  return value as Record<string, unknown>;
}
function text(value: unknown, field: string, max: number) {
  if (typeof value !== "string" || value.length > max || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) reject(field);
  return value.trim().normalize("NFC");
}
function status(value: unknown): SupplierStatus {
  if (value !== "ACTIVE" && value !== "ARCHIVED") reject("status");
  return value;
}
export const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

export function parseSupplier(body: unknown) {
  const row = record(body, ["name","code","branchIds","status","paymentTerms","leadTimeDays","contacts","taxId",
    "bankLast4","notes","confirmDuplicate"]);
  const name = text(row.name, "name", 120), code = text(row.code, "code", 32).toUpperCase();
  if (!name) reject("name");
  if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(code)) reject("code");
  if (!Array.isArray(row.branchIds) || !row.branchIds.length || row.branchIds.length > 100) reject("branchIds");
  const branchIds = row.branchIds.map(id).sort();
  if (new Set(branchIds).size !== branchIds.length) reject("branchIds");
  const leadTimeDays = row.leadTimeDays;
  if (leadTimeDays !== null && (typeof leadTimeDays !== "number" || !Number.isInteger(leadTimeDays)
    || leadTimeDays < 0 || leadTimeDays > 3650)) reject("leadTimeDays");
  if (typeof row.confirmDuplicate !== "boolean") reject("confirmDuplicate");
  if (!Array.isArray(row.contacts) || row.contacts.length > 10) reject("contacts");
  const contacts = row.contacts.map(input => {
    const contact = record(input, ["name","email","phone"]);
    const email = text(contact.email, "email", 254), phone = text(contact.phone, "phone", 32);
    const person = text(contact.name, "contact name", 100);
    if (!person || (!email && !phone)) reject("contacts");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) reject("email");
    if (phone && (!/^\+?[\d ().-]+$/.test(phone) || phone.replace(/\D/g,"").length < 3)) reject("phone");
    return { name: person, email, phone };
  });
  const bankLast4 = text(row.bankLast4, "bankLast4", 4);
  if (bankLast4 && !/^\d{4}$/.test(bankLast4)) reject("bankLast4");
  return { name, code, branchIds, status: status(row.status), paymentTerms: text(row.paymentTerms, "paymentTerms", 160),
    leadTimeDays, confirmDuplicate: row.confirmDuplicate,
    privateFields: { contacts, bankLast4, taxId: text(row.taxId,"taxId",80), notes: text(row.notes,"notes",500) } };
}

export function filters(input: Record<string,unknown>, mode: "directory" | "lookup" | "export") {
  const { q, branchId, status: state, ...page } = input;
  if (mode === "export" && Object.keys(page).length) invalid("query");
  if (mode === "lookup" && (!branchId || state !== undefined)) invalid("branchId");
  const { limit, cursor } = new PaginationPipe().transform(page);
  if (limit > 50) invalid("limit");
  return { limit, cursor, q: q === undefined ? "" : nameKey(text(q,"q",120)),
    branchId: branchId === undefined ? null : id(branchId),
    status: mode === "lookup" ? "ACTIVE" : state === undefined ? null : status(state) };
}

export function csv(rows: Summary[]) {
  const cell = (value: string) => '"' + (/^\s*[=+\-@]/u.test(value) ? "'" : "") + value.replaceAll('"','""') + '"';
  return ["schema,supplier_id,code,name,status,branch_ids,terms,lead_days,version", ...rows.map(row =>
    ["1",row.id,row.code,row.name,row.status,row.branchIds.join("|"),row.paymentTerms,
      String(row.leadTimeDays ?? ""),String(row.version)].map(cell).join(","))].join("\r\n") + "\r\n";
}
