import { Body, Controller, Get, HttpException, Inject, Param, Post, Put, Query, Req, Res, StreamableFile } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { responseHeaders, scope } from "./controller.js";
import { CatalogMediaService } from "./media.js";
import { identifier } from "./model.js";

function context(request: ContractRequest, response: ServerResponse, productId: string, signed = false) {
  responseHeaders(response);
  if (request.query && Object.keys(request.query).some(key => !signed || key !== "grant")) invalid("query");
  return [scope(request), identifier(productId, "productId", true)] as const;
}

function bytes(request: ContractRequest, expected: number) {
  if (request.headers["content-type"] !== "application/octet-stream"
      || (request.headers["content-encoding"] && request.headers["content-encoding"] !== "identity")) {
    throw new HttpException("Unsupported upload type", 415);
  }
  if (request.headers["content-length"] !== String(expected)) invalid("Content-Length");
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const timer = setTimeout(() => finish(new HttpException("Upload timed out", 503)), 3000);
    function finish(error?: Error) {
      clearTimeout(timer);
      request.off("data", data).off("end", end).off("error", failed).off("aborted", failed);
      if (error) { request.resume(); reject(error); }
      else resolve(Buffer.concat(chunks, length));
    }
    function data(chunk: Buffer) {
      length += chunk.length;
      if (length > expected) finish(new HttpException("Upload too large", 413));
      else chunks.push(chunk);
    }
    function end() { finish(length === expected ? undefined : new HttpException("Upload incomplete", 400)); }
    function failed() { finish(new HttpException("Upload incomplete", 400)); }
    if (request.destroyed || request.readableEnded) failed();
    else request.on("data", data).once("end", end).once("error", failed).once("aborted", failed);
  });
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/catalog/products/:productId/media")
export class CatalogMediaController {
  constructor(@Inject(CatalogMediaService) private readonly service: CatalogMediaService) {}

  @Get()
  async list(@Req() req: ContractRequest, @Param("productId") product: string, @Res({ passthrough: true }) res: ServerResponse) {
    const result = await this.service.list(...context(req, res, product));
    responseHeaders(res, result.version);
    return result;
  }

  @Post("intents")
  @RequireIdempotency()
  create(@Req() req: ContractRequest, @Param("productId") product: string, @Body() body: unknown,
    @Res({ passthrough: true }) res: ServerResponse) {
    return this.service.create(...context(req, res, product), {
      key: req.idempotencyKey!, requestId: req.requestId ?? randomUUID(),
    }, body);
  }

  @Put(":mediaId/content")
  upload(@Req() req: ContractRequest, @Param("productId") product: string, @Param("mediaId") media: string,
    @Res({ passthrough: true }) res: ServerResponse) {
    return this.service.upload(...context(req, res, product), identifier(media, "mediaId", true), size => bytes(req, size));
  }

  @Get(":mediaId/content")
  async download(@Req() req: ContractRequest, @Param("productId") product: string, @Param("mediaId") media: string,
    @Query("grant") grant: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    const file = await this.service.download(...context(req, res, product, true), identifier(media, "mediaId", true), grant);
    res.setHeader("X-Content-Type-Options", "nosniff");
    return new StreamableFile(file, { type: "application/octet-stream", length: file.length });
  }

  @Put()
  @RequireIdempotency()
  async arrange(@Req() req: ContractRequest, @Param("productId") product: string, @Body() body: unknown,
    @Res({ passthrough: true }) res: ServerResponse) {
    const result = await this.service.arrange(...context(req, res, product), {
      key: req.idempotencyKey!, requestId: req.requestId ?? randomUUID(), ifMatch: req.headers["if-match"],
    }, body);
    responseHeaders(res, result.version);
    return result;
  }
}
