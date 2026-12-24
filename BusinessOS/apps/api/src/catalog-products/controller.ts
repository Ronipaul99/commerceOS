import { Body, ConflictException, Controller, Get, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { barcodeQuery, identifier, listQuery } from "./model.js";
import { CatalogProductsService } from "./service.js";

export function scope(request: ContractRequest) {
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

export function responseHeaders(response: ServerResponse, version?: number) {
  response.setHeader("Cache-Control", "private, no-store");
  if (version !== undefined) response.setHeader("ETag", versionTag(version));
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/catalog/products")
export class CatalogProductsController {
  constructor(@Inject(CatalogProductsService) private readonly service: CatalogProductsService) {}

  @Get()
  async list(@Req() request: ContractRequest, @Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: ServerResponse) {
    responseHeaders(response);
    return this.service.list(scope(request), listQuery(query));
  }

  @Get("lookup/barcode")
  async lookupBarcode(@Req() request: ContractRequest, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    responseHeaders(response);
    return this.service.lookupBarcode(scope(request), barcodeQuery(query));
  }

  @Get(":productId")
  async get(@Req() request: ContractRequest, @Param("productId") id: string, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    if (Object.keys(query).length) invalid("query");
    const product = await this.service.get(scope(request), identifier(id, "productId", true));
    responseHeaders(response, product.version);
    return product;
  }

  @Get(":productId/barcodes")
  async barcodes(@Req() request: ContractRequest, @Param("productId") id: string, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    if (Object.keys(query).length) invalid("query");
    const result = await this.service.barcodes(scope(request), identifier(id, "productId", true));
    responseHeaders(response, result.version);
    return result;
  }

  @Post()
  @RequireIdempotency()
  async create(@Req() request: ContractRequest, @Body() body: unknown, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    if (Object.keys(query).length) invalid("query");
    const result = await this.service.write(scope(request), { key: request.idempotencyKey!, requestId: request.requestId ?? randomUUID() }, body);
    responseHeaders(response, result.version);
    return result;
  }

  @Put(":productId/barcodes")
  @RequireIdempotency()
  async aliases(@Req() request: ContractRequest, @Param("productId") id: string, @Body() body: unknown,
    @Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: ServerResponse) {
    if (Object.keys(query).length) invalid("query");
    const result = await this.service.write(scope(request), {
      key: request.idempotencyKey!, requestId: request.requestId ?? randomUUID(), ifMatch: request.headers["if-match"],
    }, body, identifier(id, "productId", true), true);
    responseHeaders(response, result.version);
    return result;
  }

  @Put(":productId")
  @RequireIdempotency()
  async update(@Req() request: ContractRequest, @Param("productId") id: string, @Body() body: unknown,
    @Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: ServerResponse) {
    if (Object.keys(query).length) invalid("query");
    const result = await this.service.write(scope(request), {
      key: request.idempotencyKey!, requestId: request.requestId ?? randomUUID(), ifMatch: request.headers["if-match"],
    }, body, identifier(id, "productId", true));
    responseHeaders(response, result.version);
    return result;
  }
}
