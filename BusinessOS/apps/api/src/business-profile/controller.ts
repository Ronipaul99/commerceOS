import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, PaginationPipe, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { profileDecision, profileId, profileProposal } from "./input.js";
import { BusinessProfileService } from "./service.js";

function scope(request: ContractRequest) {
  const auth = requireExecutionContext(request).auth;
  const version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}(?![\s\S])/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  if (auth.revision.split(".", 1)[0] !== version) {
    throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  }
  return auth;
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/settings/business-profile")
export class BusinessProfileController {
  constructor(@Inject(BusinessProfileService) private readonly service: BusinessProfileService) {}

  @Get()
  current(@Req() request: ContractRequest, @Query() query: Record<string, unknown>) {
    if (Object.keys(query).length) invalid("query");
    return this.service.current(scope(request));
  }

  @Get("history")
  history(@Req() request: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.history(scope(request), query);
  }

  @Get("proposals")
  proposals(@Req() request: ContractRequest, @Query(new PaginationPipe()) query: { limit: number; cursor?: string }) {
    return this.service.proposals(scope(request), query);
  }

  @Patch()
  @HttpCode(201)
  @RequireIdempotency()
  async propose(@Req() request: ContractRequest, @Body() value: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    const result = await this.service.propose(scope(request), request.idempotencyKey!, request.requestId ?? randomUUID(), profileProposal(value));
    response.setHeader("ETag", versionTag(result.revision));
    return result;
  }

  @Post("proposals/:proposalId/decision")
  @HttpCode(200)
  @RequireIdempotency()
  async decide(@Req() request: ContractRequest, @Param("proposalId") id: string, @Body() value: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    const result = await this.service.decide(scope(request), request.idempotencyKey!, request.requestId ?? randomUUID(),
      profileId(id), request.headers["if-match"], profileDecision(value));
    response.setHeader("ETag", versionTag(result.proposal.revision));
    return result;
  }
}
