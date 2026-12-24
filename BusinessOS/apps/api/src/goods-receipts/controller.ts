import {Body,Controller,Get,Inject,Param,Post,Query,Req,Res} from "@nestjs/common";
import type {ServerResponse} from "node:http";
import {randomUUID} from "node:crypto";
import {responseHeaders,scope} from "../catalog-products/controller.js";
import {invalid,RequireIdempotency} from "../http/contract.js";
import type {ContractRequest} from "../http/contract.js";
import {RequireScope} from "../http/scoped.js";
import {CookieAuth} from "../security/http.js";
import {workspaceRead} from "../workspaces/service.js";
import {GoodsReceipts} from "./service.js";
import {tag} from "./model.js";

function context(req:ContractRequest,res:ServerResponse,list=false) {
  responseHeaders(res);
  if(!list && Object.keys(req.query??{}).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/goods-receipts")
export class ReceiptController {
  constructor(@Inject(GoodsReceipts) private readonly receipts:GoodsReceipts){}

  @Get("cartons/lookup")
  lookup(@Req() req:ContractRequest,
    @Res({passthrough:true}) res:ServerResponse,
    @Query() query:Record<string,unknown>){
    return this.receipts.lookup(context(req,res,true),query);
  }

  @Post("orders/:orderId/cartons")
  @RequireIdempotency()
  assign(@Req() req:ContractRequest,
    @Res({passthrough:true}) res:ServerResponse,
    @Param("orderId") orderId:string,
    @Body() body:unknown){
    return this.receipts.assign(context(req,res),orderId,body,req.headers["if-match"],req.idempotencyKey!);
  }

  @Post("cartons/:cartonId/receive")
  @RequireIdempotency()
  receive(@Req() req:ContractRequest,
    @Res({passthrough:true}) res:ServerResponse,
    @Param("cartonId") cartonId:string,
    @Body() body:unknown){
    return this.receipts.post(context(req,res),body,req.headers["if-match"],req.idempotencyKey!,req.requestId??randomUUID(),cartonId);
  }

  @Get(":receiptId/labels")
  labels(@Req() req:ContractRequest,
    @Res({passthrough:true}) res:ServerResponse,
    @Param("receiptId") receiptId:string){
    return this.receipts.labels(context(req,res),receiptId);
  }

  @Post(":receiptId/labels")
  @RequireIdempotency()
  issue(@Req() req:ContractRequest,
    @Res({passthrough:true}) res:ServerResponse,
    @Param("receiptId") receiptId:string,
    @Body() body:unknown){
    return this.receipts.labelAction(context(req,res),receiptId,body,req.headers["if-match"],req.idempotencyKey!);
  }

  @Post(":receiptId/labels/:batchId/confirm")
  @RequireIdempotency()
  confirm(@Req() req:ContractRequest,
    @Res({passthrough:true}) res:ServerResponse,
    @Param("receiptId") receiptId:string,
    @Param("batchId") batchId:string,
    @Body() body:unknown){
    return this.receipts.labelAction(context(req,res),receiptId,body,req.headers["if-match"],req.idempotencyKey!,batchId);
  }

  @Get("orders")
  orders(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.receipts.page(context(req,res,true),query,true);
  }

  @Get("orders/:orderId")
  async order(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("orderId") order:string){
    const result=await this.receipts.order(context(req,res),order);
    res.setHeader("ETag",tag(result));
    return result;
  }

  @Get()
  history(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.receipts.page(context(req,res,true),query,false);
  }

  @Get(":receiptId")
  detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("receiptId") receipt:string){
    return this.receipts.detail(context(req,res),receipt);
  }

  @Post()
  @RequireIdempotency()
  post(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    return this.receipts.post(context(req,res),body,req.headers["if-match"],req.idempotencyKey!,req.requestId??randomUUID());
  }
}
