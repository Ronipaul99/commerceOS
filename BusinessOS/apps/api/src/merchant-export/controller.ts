import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { id, unavailable } from "./model.js";
import type { ExportInput } from "./model.js";
import { MerchantPrivacy } from "./privacy.js";
import { MerchantReports } from "./reports.js";

function scope(request: ContractRequest) {
  const auth = requireExecutionContext(request).auth, version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  if (auth.revision.split(".", 1)[0] !== version) throw new ConflictException({
    code: "VERSION_CONFLICT", message: "The workspace selection has changed.",
  });
  return auth;
}

function closedObject(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) invalid("body");
  return value as Record<string, unknown>;
}

function noQuery(request: ContractRequest) {
  if (request.query && Object.keys(request.query).length) invalid("query");
}

function empty(request: ContractRequest) {
  noQuery(request);
  closedObject(request.body, []);
}

function pagination(query: Record<string, unknown>) {
  const { limit = "25", cursor, ...extra } = query;
  if (Object.keys(extra).length) invalid("query");
  if (typeof limit !== "string" || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) invalid("limit");
  if (cursor !== undefined && (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,200}\.[A-Za-z0-9_-]{43}$/.test(cursor))) invalid("cursor");
  return { limit: Number(limit), cursor };
}

function privateResponse(response: ServerResponse) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/exports")
export class MerchantExportController {
  constructor(@Inject(MerchantReports) private readonly reports: MerchantReports) {}

  @Post()
  @HttpCode(202)
  @RequireIdempotency()
  @AllowBranchBodyTarget()
  create(@Req() request: ContractRequest, @Body() body: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    const { dataset, format, branchId } = closedObject(body, ["dataset", "format", "branchId"]);
    if (format !== "CSV" && format !== "JSON") invalid("format");
    if (dataset !== "OPENING_STOCK" && dataset !== "CATALOG" && dataset !== "CUSTOMERS") invalid("dataset");
    if (dataset !== "OPENING_STOCK" && branchId !== undefined) invalid("branchId");
    const input: ExportInput = { dataset, format, branchId: dataset === "OPENING_STOCK" ? id(branchId, "branchId") : null };
    privateResponse(response);
    return this.reports.create(scope(request), input, request.idempotencyKey!, request.requestId!);
  }

  @Get()
  list(@Req() request: ContractRequest, @Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: ServerResponse) {
    const { limit, cursor } = pagination(query);
    privateResponse(response);
    return this.reports.list(scope(request), limit, cursor);
  }

  @Get(":id")
  async detail(@Req() request: ContractRequest, @Param("id") job: string, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    privateResponse(response);
    const result = await this.reports.detail(scope(request), id(job));
    response.setHeader("ETag", versionTag(result.version));
    return result;
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@Req() request: ContractRequest, @Param("id") job: string, @Res({ passthrough: true }) response: ServerResponse) {
    empty(request);
    privateResponse(response);
    return this.reports.cancel(scope(request), id(job), request.headers["if-match"], request.requestId!);
  }

  @Post(":id/download-grants")
  @RequireIdempotency()
  issueGrant(@Req() request: ContractRequest, @Param("id") job: string, @Res({ passthrough: true }) response: ServerResponse) {
    empty(request);
    privateResponse(response);
    return this.reports.issueGrant(scope(request), id(job), request.headers["if-match"], request.idempotencyKey!, request.requestId!);
  }

  @Post(":id/download")
  async download(@Req() request: ContractRequest, @Param("id") job: string, @Res() response: ServerResponse) {
    empty(request);
    privateResponse(response);
    const proof = request.headers["x-export-grant"];
    if (typeof proof !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(proof)) throw unavailable();
    const file = await this.reports.download(scope(request), id(job), proof, request.requestId!);
    response.setHeader("Content-Type", file.format === "CSV" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8");
    response.setHeader("Content-Disposition", 'attachment; filename="businessos-export.' + file.format.toLowerCase() + '"');
    response.setHeader("Content-Length", String(file.bytes.length));
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Export-Schema-Version", String(file.schemaVersion));
    response.setHeader("X-Export-Snapshot-At", file.snapshotAt);
    response.statusCode = 200;
    response.end(file.bytes);
  }
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/privacy-requests")
export class MerchantPrivacyController {
  constructor(@Inject(MerchantPrivacy) private readonly privacy: MerchantPrivacy) {}

  @Post()
  @RequireIdempotency()
  create(@Req() request: ContractRequest, @Body() body: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    const { type, customerId } = closedObject(body, ["type", "customerId"]);
    if (type !== "ACCESS" && type !== "CORRECTION" && type !== "ERASURE" && type !== "WORKSPACE_CLOSURE") invalid("type");
    if (type === "WORKSPACE_CLOSURE" && customerId !== undefined) invalid("customerId");
    privateResponse(response);
    return this.privacy.create(scope(request), { type, customerId: type === "WORKSPACE_CLOSURE" ? null : id(customerId, "customerId") },
      request.idempotencyKey!, request.requestId!);
  }

  @Get()
  list(@Req() request: ContractRequest, @Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: ServerResponse) {
    const { limit, cursor } = pagination(query);
    privateResponse(response);
    return this.privacy.list(scope(request), limit, cursor);
  }

  @Post(":id/withdraw")
  @HttpCode(200)
  withdraw(@Req() request: ContractRequest, @Param("id") requestId: string, @Res({ passthrough: true }) response: ServerResponse) {
    empty(request);
    privateResponse(response);
    return this.privacy.withdraw(scope(request), id(requestId), request.headers["if-match"], request.requestId!);
  }
}
