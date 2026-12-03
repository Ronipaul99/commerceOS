import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, PaginationPipe, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { BranchSettingsService } from "./service.js";
import type { BranchUpdate, LocationKind, Resource } from "./service.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
function identifier(value: unknown, field: string) {
  if (typeof value !== "string" || !uuid.test(value)) invalid(field);
  return value;
}

function object(value: unknown, keys: string[]) {
  if (value === null || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) invalid("body");
  return value as Record<string, unknown>;
}

function name(value: unknown) {
  if (typeof value !== "string" || value.length > 500) invalid("name");
  const normalized = value.trim().normalize("NFC");
  if (normalized.length === 0 || [...normalized].length > 120 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(normalized)) invalid("name");
  return normalized;
}

function code(value: unknown) {
  if (typeof value !== "string" || !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(value)) invalid("code");
  return value;
}

function locationKind(value: unknown): LocationKind {
  if (value !== "WAREHOUSE" && value !== "IN_STORE") invalid("kind");
  return value;
}

function childResource(value: string): Resource {
  if (value !== "locations" && value !== "registers") invalid("resource");
  return value;
}

function scope(request: ContractRequest) {
  const auth = requireExecutionContext(request).auth;
  const version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  if (auth.revision.split(".", 1)[0] !== version) {
    throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  }
  return auth;
}

function hours(value: unknown, zone: unknown): Pick<BranchUpdate, "operatingHours" | "hoursTimezone"> {
  if (value === null && zone === null) return { operatingHours: null, hoursTimezone: null };
  if (typeof zone !== "string" || zone.length > 80 || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(zone)
      || !Array.isArray(value) || value.length < 1 || value.length > 28) invalid("operatingHours");
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); }
  catch { invalid("hoursTimezone"); }
  const intervals = value.map(entry => {
    const { weekday, start, end } = object(entry, ["weekday", "start", "end"]);
    if (typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 1 || weekday > 7 ||
        typeof start !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) ||
        typeof end !== "string" || !/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(end) || start >= end) invalid("operatingHours");
    return { weekday, start, end };
  }).sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  for (let i = 1; i < intervals.length; i++) {
    const last = intervals[i - 1]!, current = intervals[i]!;
    if (current.weekday === last.weekday && current.start < last.end) invalid("operatingHours");
  }
  return { operatingHours: intervals, hoursTimezone: zone };
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/settings/branches")
export class BranchSettingsController {
  constructor(@Inject(BranchSettingsService) private readonly service: BranchSettingsService) {}

  @Get()
  list(@Req() request: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.list(scope(request), query);
  }

  @Get(":branchId")
  async detail(@Req() request: ContractRequest, @Param("branchId") branchId: string,
    @Res({ passthrough: true }) response: ServerResponse) {
    const result = await this.service.current(scope(request), identifier(branchId, "branchId"));
    response.setHeader("ETag", versionTag(result.version));
    return result;
  }

  @Post()
  @RequireIdempotency()
  create(@Req() request: ContractRequest, @Body() input: unknown) {
    const body = object(input, ["code", "name", "initialLocation"]);
    const initial = object(body.initialLocation, ["code", "name", "kind"]);
    return this.service.createBranch(scope(request), request.idempotencyKey!, {
      code: code(body.code), name: name(body.name),
      initialLocation: { code: code(initial.code), name: name(initial.name), kind: locationKind(initial.kind) },
    }, request.requestId ?? randomUUID());
  }

  @Put(":branchId")
  @RequireIdempotency()
  update(@Req() request: ContractRequest, @Param("branchId") id: string, @Body() input: unknown) {
    const body = object(input, ["name", "status", "primaryLocationId", "fulfillmentOriginId", "operatingHours", "hoursTimezone"]);
    if (body.status !== "ACTIVE" && body.status !== "ARCHIVED") invalid("status");
    return this.service.changeBranch(scope(request), request.idempotencyKey!, identifier(id, "branchId"),
      request.headers["if-match"], request.requestId ?? randomUUID(), {
        name: name(body.name), status: body.status, primaryLocationId: identifier(body.primaryLocationId, "primaryLocationId"),
        fulfillmentOriginId: identifier(body.fulfillmentOriginId, "fulfillmentOriginId"), ...hours(body.operatingHours, body.hoursTimezone),
      });
  }

  @Post(":branchId/actions/:action")
  @HttpCode(200)
  @RequireIdempotency()
  branchAction(@Req() request: ContractRequest, @Param("branchId") id: string, @Param("action") action: string, @Body() input: unknown) {
    object(input, []);
    if (action !== "remove" && action !== "set-default") invalid("action");
    return this.service.changeBranch(scope(request), request.idempotencyKey!, identifier(id, "branchId"),
      request.headers["if-match"], request.requestId ?? randomUUID(), action);
  }

  @Get(":branchId/:resource")
  listChildren(@Req() request: ContractRequest, @Param("branchId") branchId: string, @Param("resource") resource: string,
    @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.list(scope(request), query, identifier(branchId, "branchId"), childResource(resource));
  }

  @Post(":branchId/:resource")
  @RequireIdempotency()
  createChild(@Req() request: ContractRequest, @Param("branchId") branchId: string, @Param("resource") resource: string, @Body() input: unknown) {
    return this.saveChild(request, branchId, childResource(resource), input);
  }

  @Put(":branchId/:resource/:id")
  @RequireIdempotency()
  updateChild(@Req() request: ContractRequest, @Param("branchId") branchId: string, @Param("resource") resource: string,
    @Param("id") id: string, @Body() input: unknown) {
    return this.saveChild(request, branchId, childResource(resource), input, identifier(id, "id"));
  }

  @Post(":branchId/:resource/:id/remove")
  @HttpCode(200)
  @RequireIdempotency()
  removeChild(@Req() request: ContractRequest, @Param("branchId") branchId: string, @Param("resource") resource: string,
    @Param("id") id: string, @Body() input: unknown) {
    object(input, []);
    return this.service.changeChild(scope(request), request.idempotencyKey!, identifier(branchId, "branchId"),
      childResource(resource), request.requestId ?? randomUUID(), "REMOVED", undefined, identifier(id, "id"), request.headers["if-match"]);
  }

  private saveChild(request: ContractRequest, branchId: string, resource: Resource, input: unknown, id?: string) {
    const discriminator = resource === "locations" ? "kind" : "stockLocationId";
    const body = object(input, id ? ["name", discriminator] : ["code", "name", discriminator]);
    const resourceInput = resource === "locations" ? { kind: locationKind(body.kind) }
      : { stockLocationId: identifier(body.stockLocationId, "stockLocationId") };
    return this.service.changeChild(scope(request), request.idempotencyKey!, identifier(branchId, "branchId"), resource,
      request.requestId ?? randomUUID(), id ? "UPDATED" : "CREATED",
      { code: id ? "" : code(body.code), name: name(body.name), ...resourceInput }, id, request.headers["if-match"]);
  }
}
