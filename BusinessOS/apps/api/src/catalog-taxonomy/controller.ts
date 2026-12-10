import { Body, ConflictException, Controller, Get, HttpCode, Inject, Post, Put, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { CatalogTaxonomyService } from "./service.js";

function scope(request: ContractRequest, query: Record<string, unknown>) {
  if (Object.keys(query).length) invalid("query");
  const version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  const { auth } = requireExecutionContext(request);
  if (version !== auth.revision.split(".", 1)[0]) {
    throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  }
  return auth;
}

function respond<T extends { revision: number }>(response: ServerResponse, result: T) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("ETag", versionTag(result.revision));
  return result;
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/catalog/taxonomy")
export class CatalogTaxonomyController {
  constructor(@Inject(CatalogTaxonomyService) private readonly service: CatalogTaxonomyService) {}

  @Get()
  async get(@Req() request: ContractRequest, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    return respond(response, await this.service.get(scope(request, query)));
  }

  @Put()
  @RequireIdempotency()
  async save(@Req() request: ContractRequest, @Query() query: Record<string, unknown>, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    return respond(response, await this.service.save(scope(request, query), {
      key: request.idempotencyKey!, requestId: request.requestId ?? randomUUID(), ifMatch: request.headers["if-match"],
    }, body));
  }

  @Get("export")
  async export(@Req() request: ContractRequest, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    const result = await this.service.export(scope(request, query));
    response.setHeader("Content-Disposition", 'attachment; filename="catalog-taxonomy.json"');
    return respond(response, result);
  }

  @Post("validate")
  @HttpCode(200)
  async validate(@Req() request: ContractRequest, @Query() query: Record<string, unknown>, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    return respond(response, await this.service.validate(scope(request, query), body));
  }
}
