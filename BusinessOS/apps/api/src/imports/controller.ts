import { Body, ConflictException, Controller, Get, HttpCode, HttpException, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ServerResponse } from "node:http";
import { invalid, RequireIdempotency, versionTag } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { requireExecutionContext, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { empty, id, intent, kind, match, preview, rowQuery } from "./input.js";
import { ImportService } from "./service.js";

export function scope(request: ContractRequest) {
  const auth = requireExecutionContext(request).auth, version = request.headers["x-workspace-context-version"];
  if (typeof version !== "string" || !/^[1-9][0-9]{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) {
    invalid("X-Workspace-Context-Version");
  }
  if (auth.revision.split(".", 1)[0] !== version) {
    throw new ConflictException({ code: "VERSION_CONFLICT", message: "The workspace selection has changed." });
  }
  return auth;
}
export function noQuery(request: ContractRequest) {
  if (request.query && Object.keys(request.query).length) invalid("query");
}
export function result<T extends { version: number }>(response: ServerResponse, value: T) {
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("ETag", versionTag(value.version));
  return value;
}
function csvHeaders(response: ServerResponse, filename: string) {
  response.setHeader("Content-Type", "text/csv; charset=utf-8");
  response.setHeader("Content-Disposition", 'attachment; filename="' + filename + '"');
  response.setHeader("Cache-Control", "private, no-store");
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
@Controller("api/v1/imports")
export class ImportController {
  constructor(@Inject(ImportService) private readonly service: ImportService) {}

  @Get("templates/:kind")
  async template(@Req() request: ContractRequest, @Param("kind") type: string, @Res() response: ServerResponse) {
    noQuery(request);
    const selected = kind(type);
    const body = await this.service.template(scope(request), selected);
    csvHeaders(response, selected.toLowerCase() + "-template.csv");
    response.end(body);
  }

  @Post("uploads")
  @RequireIdempotency()
  async create(@Req() request: ContractRequest, @Body() body: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.create(scope(request), intent(body), request.idempotencyKey!));
  }

  @Put(":id/content")
  @HttpCode(202)
  async upload(@Req() request: ContractRequest, @Param("id") key: string, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.upload(scope(request), id(key), match(request.headers["if-match"]),
      length => bytes(request, length)));
  }

  @Post("preview")
  @HttpCode(202)
  @RequireIdempotency()
  async preview(@Req() request: ContractRequest, @Body() body: unknown, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    const input = preview(body);
    return result(response, await this.service.preview(scope(request), input.id, match(request.headers["if-match"]),
      request.idempotencyKey!, input.mapping));
  }

  @Get(":id")
  async current(@Req() request: ContractRequest, @Param("id") key: string, @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    return result(response, await this.service.get(scope(request), id(key)));
  }

  @Get(":id/rows")
  async rows(@Req() request: ContractRequest, @Param("id") key: string, @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: ServerResponse) {
    const page = await this.service.rows(scope(request), id(key), rowQuery(query));
    response.setHeader("Cache-Control", "private, no-store");
    return page;
  }

  @Get(":id/errors")
  async errors(@Req() request: ContractRequest, @Param("id") key: string, @Res() response: ServerResponse) {
    noQuery(request);
    const lines = await this.service.errors(scope(request), id(key));
    csvHeaders(response, "rejected-rows.csv");
    await pipeline(Readable.from(lines), response);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  async cancel(@Req() request: ContractRequest, @Param("id") key: string, @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse) {
    noQuery(request);
    empty(body);
    return result(response, await this.service.cancel(scope(request), id(key), match(request.headers["if-match"])));
  }
}
