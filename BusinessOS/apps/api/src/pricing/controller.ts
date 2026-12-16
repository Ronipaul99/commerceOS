import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { identifier } from "../catalog-products/model.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, AllowBranchQueryTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { PricingService } from "./service.js";

function context(req: ContractRequest, res: ServerResponse, read = false) {
  responseHeaders(res);
  if (!read && req.query && Object.keys(req.query).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/pricing")
export class PricingController {
  constructor(@Inject(PricingService) private readonly pricing: PricingService) {}

  @AllowBranchQueryTarget()
  @Get("variants/:id/schedule")
  async schedule(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Param("id") id: string, @Query() query: Record<string, unknown>) {
    const result = await this.pricing.read(context(req, res, true), identifier(id, "variantId", true), query, false);
    if ("revision" in result) responseHeaders(res, result.revision);
    return result;
  }

  @AllowBranchQueryTarget()
  @Get("variants/:id/history")
  history(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Param("id") id: string, @Query() query: Record<string, unknown>) {
    return this.pricing.read(context(req, res, true), identifier(id, "variantId", true), query, true);
  }

  @AllowBranchBodyTarget()
  @Put("variants/:id/schedule")
  @RequireIdempotency()
  async save(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Param("id") id: string, @Body() body: unknown) {
    const receipt = await this.pricing.save(context(req, res), identifier(id, "variantId", true), body, {
      key: req.idempotencyKey!, requestId: req.requestId ?? randomUUID(), match: req.headers["if-match"],
    });
    responseHeaders(res, receipt.revision);
    return receipt;
  }

  @AllowBranchBodyTarget()
  @Post("preview")
  @HttpCode(200)
  preview(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse, @Body() body: unknown) {
    return this.pricing.preview(context(req, res), body);
  }

  @AllowBranchBodyTarget("previewInput")
  @Post("overrides")
  @RequireIdempotency()
  override(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse, @Body() body: unknown) {
    return this.pricing.override(context(req, res), body, { key: req.idempotencyKey!, requestId: req.requestId ?? randomUUID() });
  }
}
