import { Body, ConflictException, Controller, Get, HttpException, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, AllowBranchQueryTarget, requireExecutionContext, RequireScope } from "../http/scoped.js";
import { uuid } from "../owner-auth/crypto.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { categories, isAction, rules } from "./capture.js";
import type { Category } from "./capture.js";
import { AuditHistoryService } from "./service.js";
import type { Filters } from "./service.js";

function id(value: unknown, field = "id") {
  if (typeof value !== "string" || !uuid.test(value)) invalid(field);
  return value;
}

function scope(request: ContractRequest) {
  const auth = requireExecutionContext(request).auth, version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  if (auth.revision.split(".", 1)[0] !== version) throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  return auth;
}

function at(input: unknown, field: string) {
  if (typeof input !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(input)) invalid(field);
  const date = new Date(input);
  if (!Number.isFinite(+date) || date.toISOString() !== (input.length === 20 ? input.replace("Z", ".000Z") : input)) invalid(field);
  return date;
}

function normalize(input: Record<string, unknown>): Filters {
  if (Object.keys(input).some(key => !["from", "to", "category", "action", "branchId"].includes(key))) invalid("filters");
  const from = at(input.from, "from"), to = at(input.to, "to");
  if (+from >= +to || +to - +from > 31 * 86400000) {
    throw new HttpException({ code: "INVALID_AUDIT_RANGE", message: "Choose a date range of up to 31 days." }, 422);
  }
  const category = input.category === undefined ? null : input.category as Category;
  const action = input.action;
  if (input.category !== undefined && !categories.includes(category!)) invalid("category");
  if (action !== undefined && !isAction(action)) invalid("action");
  if (category && isAction(action) && rules[action][0] !== category) invalid("action");
  return { from: from.toISOString(), to: to.toISOString(), category, action: isAction(action) ? action : null,
    branchId: input.branchId === undefined ? null : id(input.branchId, "branchId") };
}

function privateResponse(response: ServerResponse) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/audit-logs")
export class AuditHistoryController {
  constructor(@Inject(AuditHistoryService) private readonly audit: AuditHistoryService) {}

  @Get()
  @AllowBranchQueryTarget()
  list(@Req() request: ContractRequest, @Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: ServerResponse) {
    const { limit = "25", cursor, ...filters } = query;
    if (typeof limit !== "string" || !/^(?:[1-9][0-9]?|100)$/.test(limit)) invalid("limit");
    if (cursor !== undefined && (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,250}\.[A-Za-z0-9_-]{43}$/.test(cursor))) invalid("cursor");
    privateResponse(response);
    return this.audit.list(scope(request), normalize(filters), Number(limit), cursor);
  }

  @Get(":id")
  detail(@Req() request: ContractRequest, @Param("id") value: string, @Res({ passthrough: true }) response: ServerResponse) {
    if (request.query && Object.keys(request.query).length) invalid("query");
    privateResponse(response);
    return this.audit.detail(scope(request), id(value));
  }

  @Post("exports")
  @RequireIdempotency()
  @AllowBranchBodyTarget()
  create(@Req() request: ContractRequest, @Body() body: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    if (request.query && Object.keys(request.query).length) invalid("query");
    if (!body || typeof body !== "object" || Array.isArray(body)) invalid("body");
    const { format, ...filters } = body as Record<string, unknown>;
    if (format !== "CSV") invalid("format");
    privateResponse(response);
    return this.audit.createExport(scope(request), normalize(filters), request.idempotencyKey!, request.requestId!);
  }

  @Get("exports/:id/download")
  async download(@Req() request: ContractRequest, @Param("id") value: string, @Query() query: Record<string, unknown>,
    @Res() response: ServerResponse) {
    privateResponse(response);
    const { grant } = query;
    if (Object.keys(query).length !== 1 || typeof grant !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(grant)) {
      throw new HttpException("Unavailable", 404);
    }
    const bytes = await this.audit.download(scope(request), id(value), grant, request.requestId!);
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Disposition", 'attachment; filename="audit-history.csv"');
    response.setHeader("Content-Length", String(bytes.length));
    response.end(bytes);
  }
}
