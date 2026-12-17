import { ForbiddenException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { conflict, reject } from "../catalog-products/model.js";
import { invalid, requireCurrentVersion } from "../http/contract.js";
import { equal, mac } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";
import type { Authority, Policy } from "./evaluator.js";
import type { filters, schedule, Selection } from "./input.js";

export type Context = {
  tx: Sql; tenant: string; member: string; user: string; now: Date; policy: Policy; rights: Authority; elevated: boolean;
};
type PriceWindow = {
  priceId: string; revision: number; validFrom: Date; validUntil: Date | null; saleMinor: string;
  comparisonMinor: string | null; taxDisplay: string; policyVersion: number; costId: string | null;
  costMinor: string | null; actor: string; recordedAt: Date; currency: string; exponent: number;
};
export const current = " NOT EXISTS (SELECT 1 FROM prices newer WHERE newer.tenant_id=p.tenant_id AND newer.supersedes_id=p.id)";
const columns = 'p.id AS "priceId",p.revision,p.valid_from AS "validFrom",p.valid_until AS "validUntil",'
  + 'p.sale_minor::text AS "saleMinor",p.comparison_minor::text AS "comparisonMinor",p.tax_display AS "taxDisplay",'
  + 'p.policy_version AS "policyVersion",p.cost_snapshot_id AS "costId",p.recorded_at AS "recordedAt",'
  + 'p.membership_id::text AS actor,c.cost_minor::text AS "costMinor",pol.currency,pol.exponent';
const joins = " FROM prices p LEFT JOIN product_cost_snapshots c ON c.tenant_id=p.tenant_id AND c.id=p.cost_snapshot_id"
  + " JOIN pricing_policies pol ON pol.tenant_id=p.tenant_id AND pol.version=p.policy_version";

async function priceList(ctx: Context, scope: Selection, lock: boolean) {
  const args = [ctx.tenant, scope.branchId ?? null, scope.channelCode ?? null];
  if (lock) await ctx.tx.query("INSERT INTO price_lists(tenant_id,branch_id,channel_code,id,revision)"
    + " VALUES ($1,$2,$3,$4,1) ON CONFLICT DO NOTHING", [...args, randomUUID()]);
  const { rows: [list] } = await ctx.tx.query<{ id: string; revision: number }>("SELECT id,revision FROM price_lists"
    + " WHERE tenant_id=$1 AND branch_id IS NOT DISTINCT FROM $2::uuid AND channel_code IS NOT DISTINCT FROM $3::text"
    + (lock ? " FOR UPDATE" : ""), args);
  return list;
}

function publicRow(row: PriceWindow, rights: Authority) {
  return { priceId: row.priceId, revision: row.revision, validFrom: row.validFrom, validUntil: row.validUntil,
    saleMinor: row.saleMinor, comparisonMinor: row.comparisonMinor, taxDisplay: row.taxDisplay, policyVersion: row.policyVersion,
    currency: row.currency, exponent: row.exponent, ...(rights.readCost ? { costMinor: row.costMinor } : {}) };
}

export async function readSchedule(ctx: Context, variant: string, query: ReturnType<typeof filters>, history: boolean, key: Buffer) {
  const { tenant, member, policy, rights, now, tx } = ctx;
  const list = await priceList(ctx, query, false);
  const args = [tenant, list?.id ?? null, variant];
  const base = "SELECT " + columns + joins + " WHERE p.tenant_id=$1 AND p.list_id=$2 AND p.variant_id=$3";
  if (history) {
    const sign = (value: string) => mac(key, "price-history", tenant, member, variant, list?.id ?? "", value).toString("base64url");
    const after = query.cursor?.split(".");
    if (after && (after.length !== 3 || !/^[1-9][0-9]{0,9}$/.test(after[0]!) || !/^[0-9a-f-]{36}$/.test(after[1]!)
      || !equal(Buffer.from(sign(after[0] + "." + after[1])), Buffer.from(after[2]!)))) invalid("cursor");
    const { rows } = await tx.query<PriceWindow>(base + " AND ($4::int IS NULL OR (p.revision,p.id)<($4,$5::uuid))"
      + " ORDER BY p.revision DESC,p.id DESC LIMIT $6", [...args, after?.[0] ?? null, after?.[1] ?? null, query.limit + 1]);
    const items = rows.slice(0, query.limit).map(row => ({ ...publicRow(row, rights), actor: row.actor === member ? "you" : "member " + mac(key, "price-actor", tenant, row.actor).toString("hex").slice(0, 8),
      recordedAt: row.recordedAt }));
    const last = items.at(-1);
    const cursor = last && rows.length > query.limit ? last.revision + "." + last.priceId : null;
    return { items, nextCursor: cursor && cursor + "." + sign(cursor) };
  }
  const { rows } = await tx.query<PriceWindow>(base + " AND " + current
    + " AND (p.valid_until IS NULL OR p.valid_until>$4) ORDER BY p.valid_from", [...args, now]);
  return { revision: list?.revision ?? 1, currency: policy.currency, exponent: policy.exponent, policyVersion: policy.version,
    evaluatedAt: now, taxDisplayOptions: ["UNCONFIGURED", "INCLUSIVE", "EXCLUSIVE"], windows: rows.map(row => publicRow(row, rights)),
    capabilities: { edit: rights.edit && ctx.elevated, readCost: rights.readCost, writeCost: rights.writeCost && ctx.elevated,
      override: !!rights.overrideBps && ctx.elevated, discount: !!rights.discountBps && ctx.elevated, channels: rights.channels,
      branches: rights.branches } };
}

export async function saveSchedule(ctx: Context, variant: string, input: ReturnType<typeof schedule>, match: unknown) {
  const { tenant, tx, policy, now, member, user } = ctx;
  if (!ctx.rights.edit || (input.costMinor !== undefined && !ctx.rights.writeCost)) throw new ForbiddenException();
  const list = (await priceList(ctx, input, true))!;
  requireCurrentVersion(match, list.revision);
  const start = input.validFrom === "NOW" ? now : new Date(input.validFrom);
  const end = input.validUntil && new Date(input.validUntil);
  if (start < now || (end && end <= start)) reject("validFrom", "Choose a current or future start before the end.");
  const { rows } = await tx.query<PriceWindow>("SELECT " + columns + joins
    + " WHERE p.tenant_id=$1 AND p.list_id=$2 AND p.variant_id=$3 AND " + current
    + " AND (p.valid_until IS NULL OR p.valid_until>$4) AND ($5::timestamptz IS NULL OR p.valid_from<$5)",
    [tenant, list.id, variant, start, end]);
  const old = rows[0];
  if (rows.length > 1 || old?.priceId !== input.replacePriceId) {
    conflict("WINDOW_OVERLAP", "Choose the price being replaced or a period without an existing price.");
  }
  let cost = old?.costId ?? null;
  if (input.costMinor !== undefined) {
    cost = input.costMinor === null ? null : randomUUID();
    if (cost) await tx.query("INSERT INTO product_cost_snapshots(tenant_id,id,variant_id,policy_version,cost_minor,captured_at,membership_id,user_id)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [tenant, cost, variant, policy.version, input.costMinor, now, member, user]);
  } else if (cost && old && (old.currency !== policy.currency || old.exponent !== policy.exponent)) {
    reject("costMinor", "Review the cost snapshot for the new currency.");
  }
  const revision = list.revision + 1;
  async function append(from: Date, until: Date | null, source: Pick<PriceWindow, "saleMinor" | "comparisonMinor" | "taxDisplay" | "policyVersion" | "costId">) {
    const id = randomUUID();
    await tx.query("INSERT INTO prices(tenant_id,id,list_id,variant_id,revision,valid_from,valid_until,sale_minor,comparison_minor,"
      + "tax_display,policy_version,cost_snapshot_id,supersedes_id,recorded_at,membership_id,user_id)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)", [tenant, id, list.id, variant, revision, from, until,
      source.saleMinor, source.comparisonMinor, source.taxDisplay, source.policyVersion, source.costId, old?.priceId ?? null, now, member, user]);
    return id;
  }
  if (old && old.validFrom < start) await append(old.validFrom, start, old);
  if (old && end && (!old.validUntil || old.validUntil > end)) await append(end, old.validUntil, old);
  const priceId = await append(start, end || null, { ...input, policyVersion: policy.version, costId: cost });
  await tx.query("UPDATE price_lists SET revision=$3 WHERE tenant_id=$1 AND id=$2", [tenant, list.id, revision]);
  return { priceId, revision, policyVersion: policy.version, effectiveFrom: start.toISOString() };
}
