import type { RequestContext } from "@businessos/execution-context";
import type { Sql } from "../owner-auth/types.js";
import { identifier, conflict, reject } from "../catalog-products/model.js";
import { invalid } from "../http/contract.js";
import { decimal, scaled } from "./model.js";
import { closed } from "./reservation-model.js";

export const states = ["OPEN","SECOND_COUNT","IN_REVIEW","NEEDS_RECOUNT","POSTED","CANCELLED"] as const;
export type CountState = typeof states[number];
export type CountAuth = RequestContext["auth"];
export type CountContext = {
  tx: Sql; auth: CountAuth; tenant: string; member: string; user: string; owner: boolean; elevated: boolean;
};
export type CountRow = {
  id: string; branch_id: string; location_id: string; mode: "FULL"|"CYCLE"; state: CountState;
  round: number; version: number; policy_version: number;
  creator_id: string; creator_user: string; counter_id: string; counter_user: string;
  verifier_id: string|null; verifier_user: string|null; updated_at: Date;
};
export type CountLine = {
  id: string; variant_id: string; sku: string; unit: string; scale: number; one_piece: boolean;
  expected: string; counted: string|null; verified: string|null; counted_at: Date|null; verified_at: Date|null;
  stock_version: number; quarantine_version: number; movement_id: string|null;
};
export type CountAction = "START"|"SAVE"|"SUBMIT"|"RECOUNT"|"POST"|"CANCEL";
export type CountInput = { expectedVersion: number; quantity?: string; reason?: string };
export type CountViewer = "OWNER"|"COUNTER"|"VERIFIER"|"SUPERVISOR";
export const countId = (value: unknown, field = "id") => identifier(value,field,true);
export const isTerminal = (state: CountState) => state==="POSTED" || state==="CANCELLED";
export const isStale = () => conflict("STOCK_CHANGED","Stock or review details changed. Refresh and recount when required.");
export const stateChanged = () => conflict("COUNT_STATE_CHANGED","Refresh the count before continuing.");
export const countMismatch = () => conflict("STOCK_MISMATCH","Stock needs review. Contact the workspace owner.");

function positive(value: unknown, name: string) {
  if(typeof value !== "number" || !Number.isSafeInteger(value) || value<1 || value>2147483647) invalid(name);
  return value;
}
export function countQuantity(value: unknown, scale: number, onePiece: boolean) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,8})?$/.test(value)
      || (value.split(".")[1]?.length??0)>scale || (onePiece && scaled(value)>100000000n)) {
    reject("quantity","Enter a quantity matching this stock unit. Enter 0 when none are present.");
  }
  return decimal(scaled(value));
}

export function parseCreate(input: unknown) {
  const body = closed(input,["branchId","locationId","mode","counterMembershipId","verifierMembershipId","policyVersion","variantIds"]);
  const mode = body.mode;
  if (mode!=="FULL" && mode!=="CYCLE") invalid("mode");
  if (mode==="FULL" && body.variantIds!==undefined) invalid("variantIds");
  let ids: string[] = [];
  if (mode==="CYCLE") {
    if (!Array.isArray(body.variantIds) || !body.variantIds.length || body.variantIds.length>100) invalid("variantIds");
    ids = body.variantIds.map(id=>countId(id,"variantIds")).sort();
    if (ids.length!==new Set(ids).size) invalid("variantIds");
  }
  return { mode:mode as CountRow['mode'], ids, branchId:countId(body.branchId,"branchId"), locationId:countId(body.locationId,"locationId"),
    counter:countId(body.counterMembershipId,"counterMembershipId"),
    verifier:body.verifierMembershipId===undefined?null:countId(body.verifierMembershipId,"verifierMembershipId"),
    policy:positive(body.policyVersion,"policyVersion") };
}

export function parseCountCommand(action: Exclude<CountAction,"START">, input: unknown): CountInput {
  const body = closed(input,["expectedVersion",...action==="SAVE"?["quantity"]:["RECOUNT","CANCEL"].includes(action)?["reason"]:[]]);
  const expectedVersion = positive(body.expectedVersion,"expectedVersion");
  switch (action) {
    case "SAVE":
      countQuantity(body.quantity,8,false);
      return {expectedVersion,quantity:body.quantity as string};
    case "RECOUNT":
      if(typeof body.reason!=="string" || !["STOCK_CHANGED","ROSTER_CHANGED","TALLY_MISMATCH","COUNT_ERROR"].includes(body.reason)) invalid("reason");
      return {expectedVersion,reason:body.reason};
    case "CANCEL":
      if(body.reason!=="COUNT_CANCELLED" && body.reason!=="ASSIGNMENT_UNAVAILABLE") invalid("reason");
      return {expectedVersion,reason:body.reason};
    default: return {expectedVersion};
  }
}
