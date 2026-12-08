import { Body, ConflictException, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { activationBody, onboardingMatch, stepKey, stepWrite, validateBody } from "./input.js";
import { OnboardingService } from "./service.js";

function scope(request: ContractRequest) {
  const auth = requireExecutionContext(request).auth;
  const version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}(?![\s\S])/.test(version)
      || !Number.isSafeInteger(Number(version))) invalid("X-Workspace-Context-Version");
  if (auth.revision.split(".", 1)[0] !== version) {
    throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  }
  return auth;
}

function write(request: ContractRequest) {
  return { key: request.idempotencyKey!, revision: onboardingMatch(request.headers["if-match"]), requestId: request.requestId ?? randomUUID() };
}

function respond<T extends { revision: number }>(response: ServerResponse, result: T) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("ETag", `"${result.revision}"`);
  return result;
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/onboarding")
export class OnboardingController {
  constructor(@Inject(OnboardingService) private readonly service: OnboardingService) {}

  @Get()
  async current(@Req() request: ContractRequest, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    if (Object.keys(query).length) invalid("query");
    return respond(response, await this.service.get(scope(request)));
  }

  @Patch("steps/:step")
  @RequireIdempotency()
  async save(@Req() request: ContractRequest, @Param("step") value: string, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    const step = stepKey(value);
    return respond(response, await this.service.save(scope(request), write(request), step, stepWrite(step, body)));
  }

  @Post("validate")
  @HttpCode(200)
  @RequireIdempotency()
  async validate(@Req() request: ContractRequest, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    validateBody(body);
    return respond(response, await this.service.validate(scope(request), write(request)));
  }

  @Post("activate")
  @HttpCode(200)
  @RequireIdempotency()
  async activate(@Req() request: ContractRequest, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    return respond(response, await this.service.activate(scope(request), write(request), activationBody(body)));
  }
}
