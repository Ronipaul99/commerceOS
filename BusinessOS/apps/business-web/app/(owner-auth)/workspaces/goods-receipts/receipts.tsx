"use client";

import Link from "next/link";
import { useCallback,useEffect,useRef,useState } from "react";
import { ApiError,BusinessOSApiClient } from "@businessos/api-client";
import type { ReceiptBox,GoodsReceiptDetail,GoodsReceiptInput,GoodsReceiptPage,ReceivingOrder,ReceivingOrderPage } from "@businessos/api-contracts";
import type { Work } from "./request";
import { Labels } from "./labels";
import { BarcodeLookup,Panel } from "@businessos/ui-web";
import { useNavigationGuard } from "../navigation/context";
import { WorkspaceHeader } from "../navigation/workflows";
import { Inspection } from "./inspection";
import { Note,progress } from "./note";
import styles from "../workspace.module.css";
import css from "../purchase-orders/orders.module.css";

export function Receipts(){
  const [box,setBox]=useState<ReceiptBox>();
  const [scanError,feedback]=useState(""),[notice,tell]=useState("");
  const [orders,list]=useState<ReceivingOrderPage>();
  const [order,select]=useState<ReceivingOrder>();
  const [history,show]=useState<GoodsReceiptPage>();
  const [receipt,view]=useState<GoodsReceiptDetail>();
  const [search,query]=useState("");
  const [busy,wait]=useState(true);
  const [offline,disconnect]=useState(false);
  const [error,report]=useState("");
  const [stale,conflict]=useState(false);
  const [pending,retry]=useState<Work>();
  const [revision,renew]=useState(0);
  const dirty=useRef(false),identity=useRef("");
  const active=useRef<AbortController|null>(null);
  const alert=useRef<HTMLParagraphElement>(null);
  const disabled=busy||offline||!!pending;
  const canLeave=()=>!busy && (!dirty.current || window.confirm(pending?
    "Posting is unconfirmed. Leave and check receipt history before trying again?":"Discard this unposted delivery?"));
  useNavigationGuard(canLeave);
  const reset=useCallback(()=>{
    dirty.current=false;setBox(undefined);feedback("");tell("");retry(undefined);conflict(false);select(undefined);view(undefined);renew(n=>n+1);
  },[]);
  const clear=useCallback(()=>{
    reset();list(undefined);show(undefined);query("");identity.current="";
  },[reset]);
  const run=useCallback(async(work:Work,check=false)=>{
    if(active.current || !navigator.onLine) return;
    const controller=new AbortController();
    active.current=controller;
    const {signal}=controller;
    wait(true);if(!check) report("");
    try{
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,spaces]=await Promise.all([api.getOwnerSession({signal}),api.listWorkspaces({},{signal})]);
      if(signal.aborted) return;
      const ctx=spaces.activeContext;
      if(!ctx || session.state!=="ACTIVE"){clear();report("Sign in and choose an active workspace.");return;}
      const id=JSON.stringify([ctx.tenantId,ctx.membershipId,ctx.contextVersion,session.userId,session.assurance]);
      if(identity.current && identity.current!==id){clear();report("Access changed. Refresh goods receipts.");return;}
      identity.current=id;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(check || err && [401,403].includes(err.status)){
        clear();report("Check workspace access and owner verification.");
      }else if(err?.status===404){
        clear();report("Order, location or item unavailable. Refresh and check access.");
      }else{
        if(err?.status===409)conflict(true);
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute before retrying.":
          "Could not load receipt information. Refresh and check history before posting.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(active.current===controller){active.current=null;wait(false);}
    }
  },[clear]);
  const load=useCallback((id?:string,q="",cursor?:string)=>run(async(api,opt)=>{
    const [page,current,notes]=await Promise.all([
      id?undefined:api.listReceivingOrders({q,cursor},opt),id?api.getReceivingOrder(id,opt):undefined,
      api.listGoodsReceipts({orderId:id},opt)]);
    if(opt.signal.aborted)return;
    reset();select(current);query(q);show(notes);
    list(old=>page && cursor && old?{...page,items:[...old.items,...page.items]}:page);
  }),[run,reset]);
  const current=useRef({order,receipt});
  useEffect(()=>{current.current={order,receipt};},[order,receipt]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      active.current?.abort();active.current=null;wait(false);clear();report("Workspace changed. Refresh goods receipts.");
    });
    const check=()=>void run(async(api,opt)=>{
      const {receipt,order}=current.current;
      if(receipt){
        const latest=await api.getGoodsReceipt(receipt.id,opt);
        if(!opt.signal.aborted)view(latest);
      }else if(order){
        const fresh=await api.getReceivingOrder(order.orderId,opt);
        if(!opt.signal.aborted && (fresh.receiptSequence!==order.receiptSequence || fresh.poVersion!==order.poVersion ||
          JSON.stringify(fresh.locations)!==JSON.stringify(order.locations))){
          conflict(true);report("Order or access changed. Reload and inspect again.");
        }
      }else await api.listReceivingOrders({limit:1},opt);
    },true);
    const network=()=>{disconnect(!navigator.onLine);if(navigator.onLine)check();};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape" && current.current.order && !active.current && !dirty.current)void load();};
    const leave=(event:BeforeUnloadEvent)=>{if(dirty.current)event.preventDefault();};
    window.addEventListener("keydown",escape);window.addEventListener("focus",check);window.addEventListener("beforeunload",leave);
    window.addEventListener("offline",network);window.addEventListener("online",network);
    disconnect(!navigator.onLine);
    const params=new URLSearchParams(window.location.search),linked=params.get("receipt");
    if(navigator.onLine && linked)void run(async(api,opt)=>{
      const data=await api.getGoodsReceipt(linked,opt);
      if(!opt.signal.aborted)view(data);
    });
    else if(navigator.onLine)void load(params.get("order")??undefined);
    else wait(false);
    return ()=>{
      channel?.close();active.current?.abort();active.current=null;
      window.removeEventListener("keydown",escape);window.removeEventListener("focus",check);window.removeEventListener("beforeunload",leave);
      window.removeEventListener("offline",network);window.removeEventListener("online",network);
    };
  },[clear,load,run]);
  function detail(id:string,print=false){
    void run(async(api,opt)=>{
      const data=await api.getGoodsReceipt(id,opt);
      if(opt.signal.aborted)return;
      reset();view(data);show(undefined);list(undefined);
      if(print)requestAnimationFrame(()=>window.print());
    });
  }
  function lookup(code:string){
    if(!canLeave())return;
    void run(async(api,opt)=>{
      let scan;
      try{scan=await api.lookupReceiptCarton({code,orderId:order?.orderId},opt);}
      catch(e){
        if(opt.signal.aborted)return;
        if(e instanceof ApiError&&[400,404,409,422].includes(e.status)){
          feedback(e.status===409?e.message:"No available carton. Check the label or find the PO for manual inspection.");return;
        }
        throw e;
      }
      if(opt.signal.aborted)return;
      if(scan.receiptId){
        const data=await api.getGoodsReceipt(scan.receiptId,opt);
        if(!opt.signal.aborted){reset();show(undefined);list(undefined);view(data);tell("Already posted. Showing the original receipt.");}
        return;
      }
      const plan=scan.preview!;
      const current=await api.getReceivingOrder(plan.orderId,opt);
      if(opt.signal.aborted)return;
      if(current.poVersion!==plan.poVersion||current.receiptSequence!==plan.receiptSequence){
        feedback("The order changed. Check the label again.");return;
      }
      reset();select(current);setBox(plan);list(undefined);show(undefined);
      requestAnimationFrame(()=>document.getElementById("delivery-reference")?.focus());
    });
  }
  function assign(body:GoodsReceiptInput){
    if(!order||disabled||stale)return;
    const ifMatch='"'+order.poVersion+"-"+order.receiptSequence+'"',idempotencyKey=crypto.randomUUID();
    const save:Work=async(api,opt)=>{
      try{
        const plan=await api.assignReceiptCarton(body.orderId,{locationId:body.locationId,
          lines:body.lines.map(l=>({variantId:l.variantId,quantity:l.received}))},{...opt,ifMatch,idempotencyKey});
        if(!opt.signal.aborted){retry(undefined);setBox(plan);}
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError)||e.status>=500){
          retry(()=>save);report("Assignment unconfirmed. Retry to recover the same carton code.");return;
        }
        retry(undefined);throw e;
      }
    };
    void run(save);
  }
  function post(body:GoodsReceiptInput,checkedCode:string,discrepancy:string){
    if(!order || disabled || stale || !navigator.onLine)return;
    const ifMatch='"'+order.poVersion+"-"+order.receiptSequence+'"',idempotencyKey=crypto.randomUUID();
    const save:Work=async(api,opt)=>{
      let result,alreadyPosted=false;
      try{
        if(box){
          const response=await api.receiveCarton(box.cartonId,{receipt:body,checkedCode,source:box.source,
            ...(discrepancy?{discrepancy}:{})},{...opt,ifMatch,idempotencyKey});
          result=response.result;alreadyPosted=response.alreadyPosted;
        }else result=await api.postGoodsReceipt(body,{...opt,ifMatch,idempotencyKey});
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError) || e.status>=500){
          retry(()=>save);report("Posting unconfirmed. Retry this same delivery to recover the result.");return;
        }
        retry(undefined);throw e;
      }
      if(opt.signal.aborted)return;
      reset();show(undefined);
      if(alreadyPosted)tell("Already posted. Compare the original inspection below. No new stock added.");
      report(result.number+" posted. Check receipt history if details cannot load.");
      const latest=await api.getGoodsReceipt(result.id,opt);
      if(!opt.signal.aborted){report("");view(latest);}
    };
    void run(save);
  }
  const orderId=order?.orderId??receipt?.orderId;
  return <main className={styles.page}>
    <WorkspaceHeader title={receipt?.number??(order?"Receive "+order.number:"Goods receipts")}>
      <button disabled={disabled} onClick={()=>{if(canLeave())void load();}}>{orderId?"All deliveries":"Refresh"}</button>
    </WorkspaceHeader>
    <p ref={alert} tabIndex={-1} role="alert" className={styles.notice}>{error}</p>
    <p className={styles.notice} role="status">{offline?"Offline. Reconnect before posting.":busy?"Checking deliveries…":""}</p>
    {pending && <button disabled={busy||offline} onClick={()=>void run(pending)}>Retry delivery</button>}
    {stale && <button disabled={disabled} onClick={()=>{if(canLeave())void load(orderId);}}>Reload and inspect again</button>}
    <div className={css.stack}>
      {orderId && <div className={css.between}>
        <Link aria-disabled={busy} href={"/workspaces/purchase-orders?order="+orderId} onClick={e=>{if(!canLeave())e.preventDefault();}}>View purchase order</Link>
        {receipt && <button disabled={disabled} onClick={()=>void load(orderId)}>Order progress and receipts</button>}
      </div>}
      {notice&&<p role="status">{notice}</p>}
      {!receipt&&!box&&(orders||order)&&<Panel className={css.stack}>
        <h2>Scan carton</h2>
        <BarcodeLookup className={css.actions} disabled={disabled||stale} pending={busy} error={scanError}
          hint="Scan a planned label or supplier reference. You can also find a PO and enter quantities manually."
          actionLabel="Check carton" onChange={()=>feedback("")} onLookup={lookup}/>
      </Panel>}
      {receipt && <Labels key={receipt.id} receipt={receipt} disabled={disabled} run={run}/>}
      {receipt && <Note receipt={receipt} print={()=>detail(receipt.id,true)} disabled={disabled}/>}
      {orders && <Panel className={css.stack}>
        <h2>Ready to receive</h2>
        <form className={css.actions} onSubmit={e=>{e.preventDefault();void load(undefined,String(new FormData(e.currentTarget).get("q")).trim());}}>
          <label>Find an order<input type="search" name="q" defaultValue={search} maxLength={120} placeholder="PO number or supplier"/></label>
          <button disabled={disabled}>Search</button>
        </form>
        {!orders.items.length && <p>{search?"No matching orders.":"No open deliveries. Approved orders with outstanding quantities appear here."}</p>}
        {orders.items.map(item=><article key={item.orderId} className={css.row}>
          <strong>{item.supplierName}</strong><span>{item.branchName}</span><span>{progress[item.progress]}</span>
          <div><small>Expected</small>{item.expectedDate}</div>
          <button disabled={disabled} onClick={()=>void load(item.orderId)}>Receive {item.number}</button>
        </article>)}
        {orders.nextCursor && <button disabled={disabled} onClick={()=>void load(undefined,search,orders.nextCursor!)}>More orders</button>}
      </Panel>}
      {order && <>
        <div className={css.between}>
          <div><strong>{order.supplierName} · {order.branchName}</strong><small>Version {order.poVersion} · Expected {order.expectedDate}</small></div>
          <strong>{progress[order.progress]}</strong>
        </div>
        {order.locations.length?<Inspection key={revision} order={order} box={box} assign={assign} submit={post} disabled={disabled||stale}
          dirty={()=>{dirty.current=true;}} cancel={()=>{if(canLeave())void load(orderId);}}/>:
          <p>{["RECEIVED","CLOSED"].includes(order.progress)?"No outstanding units.":"No eligible destination. Check branch access and stock locations."}</p>}
      </>}
      {history && <Panel className={css.stack}>
        <h2>Receipt history</h2>
        {!history.items.length && <p>No receipts posted yet.</p>}
        {history.items.map(r=><article key={r.id} className={css.row}>
          <div><strong>{r.supplierName}</strong><small>{r.orderNumber} · {r.branchName}</small></div>
          <span>{new Date(r.postedAt).toLocaleDateString()}</span><span>{progress[r.progressAtPost]}</span>
          <span>{r.hasDiscrepancy?"Exceptions recorded":"Accepted in full"}</span>
          <button disabled={disabled} onClick={()=>{if(canLeave())detail(r.id);}}>Open {r.number}</button>
        </article>)}
        {history.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const next=await api.listGoodsReceipts({orderId,cursor:history.nextCursor!},opt);
          if(!opt.signal.aborted)show({...next,items:[...history.items,...next.items]});
        })}>More receipts</button>}
      </Panel>}
    </div>
  </main>;
}
