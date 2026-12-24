import { invalid } from "../http/contract.js";
import type { Sql } from "../owner-auth/types.js";
import type { Owner, Position } from "./position.js";

export type Access = "read" | "hold" | "release";
export type Line = Position & {
  sourceId: string; branchLabel: string; locationLabel: string; limit: string;
  grants: Readonly<Record<string,readonly Access[]>>;
};
export type Binding = Position & {
  tenantId: string; sourceId: string; quantity: string; reservationId: string;
  allocationLineId?: string; expectedVersion: number;
};
export type ReservationFixture = {
  enabled(tenant: string): boolean;
  accepting(tenant: string): boolean;
  policy(tenant: string): { ttlSeconds: number; version: number } | undefined;
  lines(tenant: string): readonly Line[];
  recoveryOperator?(tx: Sql, caller: unknown, tenant: string, id: string): Promise<Owner | undefined>;
  bookingGrant?(tx:Sql,caller:unknown,binding:Binding):boolean;
  authorize(tx: Sql, caller: unknown, binding: Binding, operation: "CONVERTED" | "PAYMENT_FAILED"): Promise<boolean>;
};
export type State = "ACTIVE" | "RELEASED" | "CONSUMED" | "EXPIRED";
export type Row = Position & {
  id: string; sourceId: string; quantity: string; unit: string; scale: number; state: State; version: number;
  createdAt: Date; expiresAt: Date; terminalAt: Date | null; maker: string; ttl: number; generation: number;
};
export type Actor = Owner & { owner: boolean; elevated: boolean; branches: readonly string[] };
export const fields = `id,source_id AS "sourceId",branch_id AS "branchId",location_id AS "locationId",
  variant_id AS "variantId",maker_membership_id AS maker,trim_scale(quantity)::text AS quantity,unit,scale,
  state,version,created_at AS "createdAt",expires_at AS "expiresAt",terminal_at AS "terminalAt",
  ttl_seconds AS ttl,expiry_generation AS generation`;

export function view(row: Row, at: Date) {
  const {id,sourceId,branchId,locationId,variantId,quantity,unit,state,version,createdAt,expiresAt,terminalAt} = row;
  const expiryPending = state==="ACTIVE" && expiresAt<=at;
  return {id,sourceId,sourceType:"SOCIAL",branchId,locationId,variantId,quantity,unit,
    state:expiryPending ? "EXPIRED" : state,version,createdAt:createdAt.toISOString(),expiresAt:expiresAt.toISOString(),
    terminalAt:(expiryPending ? expiresAt : terminalAt)?.toISOString() ?? null,expiryPending,checkedAt:at.toISOString()};
}
export function closed(value: unknown, allowed: string[]): Record<string,unknown> {
  if (!value || typeof value!=="object" || Array.isArray(value) || Object.keys(value).some(k=>!allowed.includes(k))) invalid("request");
  return value as Record<string,unknown>;
}
export async function clock(tx: Sql) {
  return (await tx.query<{ at: Date }>("SELECT date_trunc('milliseconds',clock_timestamp()) AS at")).rows[0]!.at;
}
export function same(a: Position,b: Position) {
  return a.branchId===b.branchId && a.locationId===b.locationId && a.variantId===b.variantId;
}
