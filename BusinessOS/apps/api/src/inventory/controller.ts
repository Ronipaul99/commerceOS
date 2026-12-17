import { Body, Controller, Get, Inject, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, AllowBranchQueryTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { InventoryService } from "./service.js";

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/inventory")
export class InventoryController {
  constructor(@Inject(InventoryService) private readonly inventory: InventoryService) {}

  @AllowBranchQueryTarget()
  @Get("balances")
  balances(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Query() query: Record<string, unknown>) {
    responseHeaders(res);
    return this.inventory.read(scope(req),query,false);
  }

  @AllowBranchQueryTarget()
  @Get("movements")
  history(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Query() query: Record<string, unknown>) {
    responseHeaders(res);
    return this.inventory.read(scope(req),query,true);
  }

  @AllowBranchBodyTarget()
  @Post("movements")
  @RequireIdempotency()
  post(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Body() body: unknown) {
    responseHeaders(res);
    if (req.query && Object.keys(req.query).length) invalid("query");
    return this.inventory.write(scope(req),body,false,req.idempotencyKey!,req.requestId ?? randomUUID());
  }

  @AllowBranchBodyTarget()
  @Post("adjustments")
  @RequireIdempotency()
  adjust(@Req() req: ContractRequest, @Res({ passthrough: true }) res: ServerResponse,
    @Body() body: unknown) {
    responseHeaders(res);
    if (req.query && Object.keys(req.query).length) invalid("query");
    return this.inventory.write(scope(req),body,true,req.idempotencyKey!,req.requestId ?? randomUUID());
  }
}
