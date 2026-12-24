import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { StockTransfers } from "./stock-transfers.js";

function context(req:ContractRequest,res:ServerResponse,query=false){
  responseHeaders(res);
  if(!query&&Object.keys(req.query??{}).length) invalid("query");
  return scope(req);
}
@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/stock-transfers")
export class TransferController {
  constructor(@Inject(StockTransfers) private readonly service:StockTransfers){}
  @Get("options")
  options(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() q:Record<string,unknown>){
    return this.service.read(context(req,res,true),q,"options");
  }
  @Get("")
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() q:Record<string,unknown>){
    return this.service.read(context(req,res,true),q,"list");
  }
  @Get(":id/lookup/barcode")
  lookupBarcode(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Query() q:Record<string,unknown>){
    return this.service.lookupBarcode(context(req,res,true),id,q);
  }
  @Get(":id/history")
  history(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() q:Record<string,unknown>,@Param("id") id:string){
    return this.service.read(context(req,res,true),q,"history",id);
  }
  @Get(":id")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string){
    const {tag,body}=await this.service.detail(context(req,res),id);
    res.setHeader("ETag",tag);
    return body;
  }
  @RequireIdempotency()
  @HttpCode(201)
  @Post("")
  request(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    return this.service.write(context(req,res),"REQUEST",body,req.idempotencyKey!,req.requestId??randomUUID());
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/approve")
  approve(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"APPROVE",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/pick")
  pick(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"PICK",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/dispatch")
  dispatch(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"DISPATCH",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/receive")
  receive(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"RECEIVE",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/cancel")
  cancel(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"CANCEL",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/exception")
  exception(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"EXCEPTION",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
  @RequireIdempotency()
  @HttpCode(200)
  @Post(":id/resolve")
  resolve(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,@Param("id") id:string){
    return this.service.write(context(req,res),"RESOLVE",body,req.idempotencyKey!,req.requestId??randomUUID(),id,req.headers["if-match"]);
  }
}
