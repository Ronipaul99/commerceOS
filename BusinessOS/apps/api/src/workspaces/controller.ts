import {
  Body, Controller, Get, HttpCode, HttpException, Inject, Post, Query, Req, Res, UnauthorizedException,
} from "@nestjs/common";
import type { ServerResponse } from "node:http";
import {
  invalid, PaginationPipe, RequireIdempotency, StringFieldsPipe, versionTag,
} from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { rejectScopeSelectors, requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { WorkspaceService, workspaceRead } from "./service.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\s\S])/;
const keysetCursor = (user: string, membership: string) => Buffer.from(JSON.stringify([user, membership])).toString("base64url");

function unwrapCursor(user: string, cursor: string | undefined) {
  if (!cursor) return;
  let decoded: unknown;
  try { decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")); }
  catch { return invalid("cursor"); }
  if (!Array.isArray(decoded) || decoded.length !== 2 || decoded[0] !== user
      || typeof decoded[1] !== "string" || !uuidPattern.test(decoded[1])
      || keysetCursor(user, decoded[1]) !== cursor) return invalid("cursor");
  return decoded[1] as string;
}

function actor(request: ContractRequest) {
  rejectScopeSelectors(request);
  const principal = request.principal;
  if (!principal?.sessionId || !uuidPattern.test(principal.subject) || !uuidPattern.test(principal.sessionId)) {
    throw new UnauthorizedException();
  }
  return { userId: principal.subject, sessionId: principal.sessionId };
}

function readVersion(value: unknown) {
  if (typeof value !== "string" || !/^[1-9]\d{0,15}(?![\s\S])/.test(value)
      || !Number.isSafeInteger(Number(value))) return invalid("X-Workspace-Context-Version");
  return Number(value);
}

@CookieAuth()
@Controller("api/v1")
export class WorkspaceController {
  constructor(@Inject(WorkspaceService) private readonly workspaces: WorkspaceService) {}

  @Post("tenants")
  @RequireIdempotency()
  create(
    @Req() request: ContractRequest,
    @Body(new StringFieldsPipe({ displayName: /^[^\p{Cc}]{0,500}(?![\s\S])/u })) body: { displayName: string },
  ) {
    const user = actor(request);
    const displayName = body.displayName.trim().normalize("NFC");
    if (Array.from(displayName).length < 1 || Array.from(displayName).length > 120
        || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(displayName)) {
      throw new HttpException({
        code: "VALIDATION_FAILED", message: "Enter a workspace name of 1 to 120 characters.", details: { field: "displayName" },
      }, 422);
    }
    return this.workspaces.create(user, displayName, request.idempotencyKey!);
  }

  @Get("me/workspaces")
  async list(
    @Req() request: ContractRequest,
    @Res({ passthrough: true }) response: ServerResponse,
    @Query(new PaginationPipe()) { limit, cursor }: { limit: number; cursor?: string },
  ) {
    const user = actor(request);
    const { nextMembershipId, ...page } = await this.workspaces.list(user, limit, unwrapCursor(user.userId, cursor));
    response.setHeader("ETag", versionTag(page.contextVersion));
    return { ...page, nextCursor: nextMembershipId ? keysetCursor(user.userId, nextMembershipId) : null };
  }

  @Post("me/active-context")
  @HttpCode(200)
  async select(
    @Req() request: ContractRequest,
    @Res({ passthrough: true }) response: ServerResponse,
    @Body(new StringFieldsPipe({ membershipId: uuidPattern })) body: { membershipId: string },
  ) {
    const user = actor(request);
    if (request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
      throw new HttpException("JSON content type required", 415);
    }
    const result = await this.workspaces.select(user, body.membershipId, request.headers["if-match"]);
    response.setHeader("ETag", versionTag(result.contextVersion));
    return result;
  }

  @Get("tenants/current")
  @RequireScope(workspaceRead)
  current(@Req() request: ContractRequest) {
    const user = actor(request);
    const expected = readVersion(request.headers["x-workspace-context-version"]);
    return this.workspaces.current(user, expected, requireExecutionContext(request).auth);
  }
}
