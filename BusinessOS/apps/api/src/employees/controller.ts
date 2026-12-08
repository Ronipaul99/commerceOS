import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res, UnauthorizedException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, PaginationPipe, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, rejectScopeSelectors, requireExecutionContext, RequireScope } from "../http/scoped.js";
import { uuid } from "../owner-auth/crypto.js";
import { approvalUnitPattern, canonicalQuantity, isRoleCode } from "../role-administration/policy.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { EmployeeService } from "./service.js";

function object(input: unknown, fields: string[]) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || fields.some(field => !Object.hasOwn(input, field))) invalid("body");
  return input as Record<string, unknown>;
}

function id(value: unknown, field = "id") {
  if (typeof value !== "string" || !uuid.test(value)) invalid(field);
  return value;
}

function scope(request: ContractRequest, hasQuery = false) {
  if (!hasQuery && request.query && Object.keys(request.query).length) invalid("query");
  const context = requireExecutionContext(request).auth, version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  if (context.revision.split(".", 1)[0] !== version) throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  return context;
}

const command = (request: ContractRequest) => ({ key: request.idempotencyKey!, match: request.headers["if-match"], requestId: request.requestId ?? randomUUID() });

function respond<T extends { version: number }>(res: ServerResponse, value: T) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("ETag", versionTag(value.version));
  return value;
}

function inviteInput(input: unknown) {
  const { email, branchId, roleCode, roleRevision, assignmentExpiresAt, maxApprovalQuantity, approvalUnitCode } = object(input,
    ["email", "branchId", "roleCode", "roleRevision", "assignmentExpiresAt", "maxApprovalQuantity", "approvalUnitCode"]);
  if (typeof email !== "string" || email.length > 254) invalid("email");
  if (!isRoleCode(roleCode) || roleRevision !== 1) invalid("roleCode");
  if (typeof assignmentExpiresAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(assignmentExpiresAt)) invalid("assignmentExpiresAt");
  const date = new Date(assignmentExpiresAt);
  if (!Number.isFinite(+date) || date.toISOString() !== (assignmentExpiresAt.length === 20 ? assignmentExpiresAt.replace("Z", ".000Z") : assignmentExpiresAt)) {
    invalid("assignmentExpiresAt");
  }
  const limit = typeof maxApprovalQuantity === "string" ? canonicalQuantity(maxApprovalQuantity) : undefined;
  if (roleCode === "BRANCH_MANAGER_STOCK") {
    if (!limit) invalid("maxApprovalQuantity");
    if (typeof approvalUnitCode !== "string" || !approvalUnitPattern.test(approvalUnitCode)) invalid("approvalUnitCode");
  } else if (maxApprovalQuantity !== null || approvalUnitCode !== null) invalid("maxApprovalQuantity");
  return { email, branchId: id(branchId, "branchId"), roleCode, roleRevision, assignmentExpiresAt: date,
    maxApprovalQuantity: limit ?? null, approvalUnitCode: typeof approvalUnitCode === "string" ? approvalUnitCode : null };
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1")
export class EmployeeController {
  constructor(@Inject(EmployeeService) private readonly service: EmployeeService) {}

  @Get("employees")
  list(@Req() req: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.list(scope(req, true), query);
  }

  @Get("employees/:id")
  async get(@Req() req: ContractRequest, @Param("id") rawId: string, @Res({ passthrough: true }) res: ServerResponse) {
    return respond(res, await this.service.get(scope(req), id(rawId)));
  }

  @Post("employees")
  @RequireIdempotency()
  async create(@Req() req: ContractRequest, @Body() input: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    const { displayName } = object(input, ["displayName"]);
    if (typeof displayName !== "string" || !displayName.trim() || Array.from(displayName.trim()).length > 120 || /[\p{Cc}\p{Cf}]/u.test(displayName)) invalid("displayName");
    return respond(res, await this.service.create(scope(req), displayName.trim(), command(req)));
  }

  @Post("employees/:id/invitations")
  @HttpCode(202)
  @RequireIdempotency()
  @AllowBranchBodyTarget()
  async issue(@Req() req: ContractRequest, @Param("id") rawId: string, @Body() input: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    return respond(res, await this.service.issue(scope(req), id(rawId), inviteInput(input), command(req)));
  }

  @Get("staff-invitations/:id")
  async getInvite(@Req() req: ContractRequest, @Param("id") rawId: string, @Res({ passthrough: true }) res: ServerResponse) {
    return respond(res, await this.service.getInvite(scope(req), id(rawId)));
  }

  @Post("staff-invitations/:id/revoke")
  @HttpCode(200)
  @RequireIdempotency()
  async revoke(@Req() req: ContractRequest, @Param("id") rawId: string, @Body() body: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    const { reasonCode } = object(body, ["reasonCode"]);
    if (reasonCode !== "INVITE_REPLACED" && reasonCode !== "ACCESS_REMOVED") invalid("reasonCode");
    return respond(res, await this.service.revoke(scope(req), id(rawId), reasonCode, command(req)));
  }

  @Post("employees/:id/offboard")
  @HttpCode(200)
  @RequireIdempotency()
  async offboard(@Req() req: ContractRequest, @Param("id") rawId: string, @Body() body: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    const { reasonCode, acknowledged } = object(body, ["reasonCode", "acknowledged"]);
    if (reasonCode !== "EMPLOYMENT_ENDED" && reasonCode !== "ACCESS_REMOVED") invalid("reasonCode");
    if (acknowledged !== true) invalid("acknowledged");
    return respond(res, await this.service.offboard(scope(req), id(rawId), reasonCode, command(req)));
  }
}

@CookieAuth()
@Controller("api/v1/staff-invitations")
export class StaffInviteAcceptanceController {
  constructor(@Inject(EmployeeService) private readonly service: EmployeeService) {}

  @Post("accept")
  @HttpCode(200)
  @RequireIdempotency()
  async accept(@Req() req: ContractRequest, @Body() body: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    rejectScopeSelectors(req);
    if (req.query && Object.keys(req.query).length) invalid("query");
    const { proof, workspaceId } = object(body, ["workspaceId", "proof"]);
    if (typeof proof !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(proof)) invalid("proof");
    const principal = req.principal;
    if (!principal?.sessionId) throw new UnauthorizedException();
    res.setHeader("Cache-Control", "private, no-store");
    return this.service.accept({ userId: principal.subject, sessionId: principal.sessionId }, id(workspaceId, "workspaceId"), proof, command(req));
  }
}
