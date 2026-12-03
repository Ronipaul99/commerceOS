import { Body, ConflictException, Controller, Get, HttpCode, HttpException, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, PaginationPipe, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { approvalUnitPattern, canonicalQuantity, isRoleCode } from "./policy.js";
import { RoleAdministrationService } from "./service.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?![\s\S])/;
const pagination = new PaginationPipe();

function id(value: unknown, field: string) {
  if (typeof value !== "string" || !uuid.test(value)) invalid(field);
  return value;
}

function body(value: unknown, fields: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || fields.some(field => !Object.hasOwn(value, field))) invalid("body");
  return value as Record<string, unknown>;
}

function scope(request: ContractRequest) {
  const context = requireExecutionContext(request).auth;
  const version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}(?![\s\S])/.test(version) ||
      !Number.isSafeInteger(Number(version))) invalid("X-Workspace-Context-Version");
  if (context.revision.split(".", 1)[0] !== version) {
    throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  }
  return context;
}

const invalidLimit = () => new HttpException({ code: "INVALID_APPROVAL_LIMIT", message: "Use a positive quantity and configured unit for stock approval only." }, 422);

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1")
export class RoleAdministrationController {
  constructor(@Inject(RoleAdministrationService) private readonly service: RoleAdministrationService) {}

  @Get("me/permissions")
  permissions(@Req() request: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.permissions(scope(request), query);
  }

  @Get("roles")
  templates(@Req() request: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.templates(scope(request), query);
  }

  @Get("role-assignments/members")
  members(@Req() request: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.members(scope(request), query);
  }

  @Get("role-assignments")
  assignments(@Req() request: ContractRequest, @Query() query: Record<string, unknown>) {
    const { membershipId, ...page } = query;
    return this.service.assignments(scope(request), pagination.transform(page),
      membershipId === undefined ? undefined : id(membershipId, "membershipId"));
  }

  @Post("role-assignments")
  @RequireIdempotency()
  @AllowBranchBodyTarget()
  async grant(@Req() request: ContractRequest, @Body() value: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    const { membershipId, branchId, roleCode, roleRevision, maxApprovalQuantity, approvalUnitCode } = body(value,
      ["membershipId", "branchId", "roleCode", "roleRevision", "maxApprovalQuantity", "approvalUnitCode"]);
    if (!isRoleCode(roleCode)) invalid("roleCode");
    if (roleRevision !== 1) invalid("roleRevision");
    let limit: string | null = null;
    let unit: string | null = null;
    if (roleCode === "BRANCH_MANAGER_STOCK") {
      limit = typeof maxApprovalQuantity === "string" ? canonicalQuantity(maxApprovalQuantity) ?? null : null;
      if (!limit || typeof approvalUnitCode !== "string" || !approvalUnitPattern.test(approvalUnitCode)) throw invalidLimit();
      unit = approvalUnitCode;
    } else if (maxApprovalQuantity !== null || approvalUnitCode !== null) {
      throw invalidLimit();
    }
    const result = await this.service.grant(scope(request), request.idempotencyKey!, request.headers["if-match"],
      request.requestId ?? randomUUID(), {
        membershipId: id(membershipId, "membershipId"), branchId: id(branchId, "branchId"),
        roleCode, roleRevision, maxApprovalQuantity: limit, approvalUnitCode: unit,
      });
    response.setHeader("ETag", versionTag(result.version));
    return result;
  }

  @Post("role-assignments/:assignmentId/revoke")
  @HttpCode(200)
  @RequireIdempotency()
  async revoke(@Req() request: ContractRequest, @Param("assignmentId") assignment: string, @Body() value: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    const { reasonCode } = body(value, ["reasonCode"]);
    if (reasonCode !== "RESPONSIBILITY_CHANGED" && reasonCode !== "INCORRECT_ASSIGNMENT" && reasonCode !== "ACCESS_REMOVED") invalid("reasonCode");
    const result = await this.service.revoke(scope(request), request.idempotencyKey!, request.headers["if-match"],
      request.requestId ?? randomUUID(), id(assignment, "assignmentId"), reasonCode);
    response.setHeader("ETag", versionTag(result.version));
    return result;
  }
}
