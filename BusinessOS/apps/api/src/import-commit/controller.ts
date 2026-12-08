import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { RequireScope } from "../http/scoped.js";
import { noQuery, result, scope } from "../imports/controller.js";
import { empty, id, match } from "../imports/input.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { policies, rowStates } from "./model.js";
import type { Decision, Policy, RowState } from "./model.js";
import { ImportCommitService } from "./service.js";

function object(value: unknown, keys: string[]) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid("body");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) invalid("body");
  return input;
}

function decision(value: unknown): Decision {
  const input = object(value, ["reviewVersion", "policy", "excludedCount", "acknowledged"]);
  const { reviewVersion, policy, excludedCount, acknowledged } = input;
  if (typeof reviewVersion !== "string" || !/^[a-f0-9]{64}$/.test(reviewVersion)) invalid("reviewVersion");
  if (!policies.includes(policy as Policy)) invalid("policy");
  if (typeof excludedCount !== "number" || !Number.isInteger(excludedCount) || excludedCount < 0 || excludedCount > 10000) invalid("excludedCount");
  if (acknowledged !== true) invalid("acknowledged");
  return { reviewVersion, policy: policy as Policy, excludedCount };
}

function query(input: Record<string, unknown>) {
  if (Object.keys(input).some(key => !["limit", "status", "cursor"].includes(key))) invalid("query");
  const { limit = "25", status, cursor } = input;
  if (typeof limit !== "string" || !/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit) > 100) invalid("limit");
  if (status !== undefined && !rowStates.includes(status as RowState)) invalid("status");
  if (cursor !== undefined && (typeof cursor !== "string" || !/^[1-9][0-9]{0,4}\.[a-f0-9]{64}$/.test(cursor))) invalid("cursor");
  return { limit: Number(limit), status: status as RowState | undefined, cursor: cursor as string | undefined };
}

const write = (request: ContractRequest) => ({ key: request.idempotencyKey!, version: match(request.headers["if-match"]), requestId: request.requestId });

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1")
export class ImportCommitController {
  constructor(@Inject(ImportCommitService) private readonly service: ImportCommitService) {}

  @Get("imports/:id/commit-review")
  async review(@Req() request: ContractRequest, @Param("id") key: string, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.review(scope(request), id(key)));
  }

  @Post("imports/:id/commit")
  @HttpCode(202)
  @RequireIdempotency()
  async admit(@Req() request: ContractRequest, @Param("id") key: string, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.admit(scope(request), id(key), write(request), decision(body)));
  }

  @Get("import-commits/:id")
  async current(@Req() request: ContractRequest, @Param("id") key: string, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.get(scope(request), id(key)));
  }

  @Get("import-commits/:id/rows")
  async rows(@Req() request: ContractRequest, @Param("id") key: string, @Query() input: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    const page = await this.service.rows(scope(request), id(key), query(input));
    response.setHeader("Cache-Control", "private, no-store");
    return page;
  }

  @Post("import-commits/:id/cancel")
  @HttpCode(200)
  @RequireIdempotency()
  cancel(@Req() request: ContractRequest, @Param("id") key: string, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    empty(body);
    return this.change(request, key, "cancel", response);
  }

  @Post("import-commits/:id/retry")
  @HttpCode(202)
  @RequireIdempotency()
  retry(@Req() request: ContractRequest, @Param("id") key: string, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    empty(body);
    return this.change(request, key, "retry", response);
  }

  @Post("import-commits/:id/reverse")
  @HttpCode(200)
  @RequireIdempotency()
  reverse(@Req() request: ContractRequest, @Param("id") key: string, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    const input = object(body, ["reasonCode", "acknowledged"]);
    if (input.reasonCode !== "IMPORT_ERROR") invalid("reasonCode");
    if (input.acknowledged !== true) invalid("acknowledged");
    return this.change(request, key, "reverse", response);
  }

  private async change(request: ContractRequest, key: string, action: "cancel" | "retry" | "reverse", response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.change(scope(request), id(key), action, write(request)));
  }
}
