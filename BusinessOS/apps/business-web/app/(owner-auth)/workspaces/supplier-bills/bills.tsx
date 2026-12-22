"use client";

import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { BusinessOSApiClient,ApiError } from "@businessos/api-client";
import type { BillInput,BillReview,BillSource,BillReceiptPage,SupplierBillPage,SupplierBillDetail } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { WorkspaceHeader } from "../navigation/workflows";
import { useNavigationGuard } from "../navigation/context";
import { display } from "../purchase-orders/editor";
import css from "../purchase-orders/orders.module.css";
import styles from "../workspace.module.css";
import { Comparison,Status } from "./comparison";
import { Editor } from "./editor";

type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
type Work=(api:BusinessOSApiClient,access:Access)=>Promise<void>;
type Review={body:BillInput;result:BillReview;ifMatch:string;idempotencyKey:string};

export function SupplierBills(){
  const [journal,show]=useState<SupplierBillPage>();
  const [available,list]=useState<BillReceiptPage>();
  const [source,begin]=useState<BillSource>();
  const [review,inspect]=useState<Review>();
  const [bill,view]=useState<SupplierBillDetail>();
  const [error,report]=useState("");
  const [busy,wait]=useState(true);
  const [offline,disconnect]=useState(false);
  const [uncertain,retry]=useState(false);
  const [stale,conflict]=useState(false);
  const request=useRef<AbortController|null>(null);
  const dirty=useRef(false),identity=useRef("");
  const alert=useRef<HTMLParagraphElement>(null),heading=useRef<HTMLHeadingElement>(null);
  const disabled=busy||offline;
  const canLeave=()=>!busy && (!dirty.current || window.confirm(uncertain?
    "Save unconfirmed. Leave and check the draft list before trying again?":"Discard this unsaved invoice?"));
  useNavigationGuard(canLeave);
  const clear=useCallback(()=>{
    dirty.current=false;retry(false);conflict(false);show(undefined);list(undefined);begin(undefined);inspect(undefined);view(undefined);
  },[]);
  const run=useCallback(async(work:Work,check=false)=>{
    if(request.current || !navigator.onLine)return;
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    wait(true);if(!check)report("");
    try{
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,spaces]=await Promise.all([api.getOwnerSession({signal}),api.listWorkspaces({},{signal})]);
      if(signal.aborted)return;
      const ctx=spaces.activeContext;
      if(!ctx || session.state!=="ACTIVE"){clear();identity.current="";report("Sign in and choose an active workspace.");return;}
      const key=JSON.stringify([ctx.tenantId,ctx.membershipId,ctx.contextVersion,session.userId,session.assurance]);
      if(identity.current && identity.current!==key){
        clear();identity.current="";report("Workspace or access changed. Refresh supplier bills.");return;
      }
      identity.current=key;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(check || err && [401,403,404].includes(err.status)){
        clear();report("Check owner access, workspace and receipt availability.");
      }else{
        if(err?.status===409)conflict(true);
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute and try again.":
          "Could not load supplier bills. Refresh and check the draft list.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(request.current===controller){request.current=null;wait(false);}
    }
  },[clear]);
  const load=useCallback((receiptId?:string)=>run(async(api,opt)=>{
    if(receiptId){
      const linked=await api.listSupplierBills({receiptId,limit:1},opt);
      const existing=linked.items[0];
      if(existing){
        const detail=await api.getSupplierBill(existing.id,opt);
        if(!opt.signal.aborted){clear();view(detail);}
      }else{
        const data=await api.getBillSource(receiptId,opt);
        if(!opt.signal.aborted){clear();begin(data);}
      }
    }else{
      const [bills,receipts]=await Promise.all([api.listSupplierBills({},opt),api.listUnbilledReceipts({},opt)]);
      if(!opt.signal.aborted){clear();show(bills);list(receipts);}
    }
  }),[run,clear]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      request.current?.abort();request.current=null;identity.current="";wait(false);clear();report("Workspace changed. Refresh supplier bills.");
    });
    const leave=(e:BeforeUnloadEvent)=>{if(dirty.current)e.preventDefault();};
    window.addEventListener("beforeunload",leave);
    disconnect(!navigator.onLine);
    if(navigator.onLine)void load(new URLSearchParams(window.location.search).get("receipt")??undefined);
    else wait(false);
    return ()=>{
      channel?.close();request.current?.abort();request.current=null;window.removeEventListener("beforeunload",leave);
    };
  },[clear,load]);
  useEffect(()=>{
    const check=()=>void run(async(api,opt)=>{
      if(bill)await api.getSupplierBill(bill.id,opt);
      else if(source && !uncertain)await api.getBillSource(source.receipts[0]!.id,opt);
      else await api.listSupplierBills({limit:1},opt);
    },true);
    const network=()=>{disconnect(!navigator.onLine);if(navigator.onLine)check();};
    window.addEventListener("focus",check);window.addEventListener("online",network);window.addEventListener("offline",network);
    return ()=>{window.removeEventListener("focus",check);window.removeEventListener("online",network);window.removeEventListener("offline",network);};
  },[run,bill,source,uncertain]);

  function preview(body:BillInput){
    if(!source || disabled)return;
    const ifMatch='"'+source.poVersion+"-"+source.receiptSequence+'"';
    void run(async(api,opt)=>{
      const result=await api.previewSupplierBill(body,{...opt,ifMatch});
      if(opt.signal.aborted)return;
      inspect({body,result,ifMatch,idempotencyKey:crypto.randomUUID()});
      requestAnimationFrame(()=>heading.current?.focus());
    });
  }
  function save(){
    if(!review || disabled || stale)return;
    const {body,idempotencyKey,ifMatch}=review;
    void run(async(api,opt)=>{
      let result;
      try{
        result=await api.createSupplierBill(body,{...opt,ifMatch,idempotencyKey});
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError) || e.status>=500){
          retry(true);report("Save unconfirmed. Retry the same draft to recover the result.");return;
        }
        retry(false);throw e;
      }
      if(opt.signal.aborted)return;
      clear();report(result.number+" saved. Check the draft list if details cannot load.");
      const detail=await api.getSupplierBill(result.id,opt);
      if(!opt.signal.aborted){view(detail);report("");}
    });
  }
  const back=()=>{if(canLeave())void load();};
  return <main className={styles.page}>
    <WorkspaceHeader title={bill?bill.number:source?"New supplier bill":"Supplier bills"}>
      <button disabled={disabled} onClick={back}>{bill||source?"All supplier bills":"Refresh"}</button>
    </WorkspaceHeader>
    <p role="alert" className={styles.notice} tabIndex={-1} ref={alert}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect before saving.":busy?"Checking supplier bills…":""}</p>
    <div className={css.stack}>
      {stale && <button disabled={disabled} onClick={back}>Reload deliveries and drafts</button>}
      {bill && <Comparison value={bill}/>}
      {source && <div hidden={!!review}>
        <Editor source={source} disabled={disabled||stale} dirty={()=>{dirty.current=true;}} preview={preview} cancel={back}/>
      </div>}
      {review && <>
        <h2 tabIndex={-1} ref={heading}>Review invoice {review.body.reference}</h2>
        <p>{review.body.invoiceDate} · Due {review.body.dueDate} · {review.result.receipts.map(r=>r.number).join(", ")}</p>
        <Comparison value={review.result}/>
        <p>Saving links these deliveries to one permanent draft. Check the supplier figures before continuing.</p>
        <div className={css.actions}>
          <button disabled={disabled||uncertain||stale} onClick={()=>inspect(undefined)}>Edit invoice</button>
          <button disabled={disabled||stale} onClick={save} data-variant="primary">{uncertain?"Retry same draft":"Save draft payable"}</button>
        </div>
      </>}
      {available && <Panel className={css.stack}>
        <h2>Unbilled deliveries</h2>
        {!available.items.length && <p>No deliveries awaiting bills. <Link href="/workspaces/goods-receipts">View goods receipts</Link></p>}
        {available.items.map(r=><article key={r.id} className={css.row}>
          <div><strong>{r.supplierName}</strong><small>{r.branchName}</small></div>
          <span>{r.orderNumber}</span><span>{r.number}</span><span>{new Date(r.postedAt).toLocaleDateString()}</span>
          <button disabled={disabled} onClick={()=>void load(r.id)}>Add bill for {r.number}</button>
        </article>)}
        {available.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const next=await api.listUnbilledReceipts({cursor:available.nextCursor!},opt);
          if(!opt.signal.aborted)list({...next,items:[...available.items,...next.items]});
        })}>More deliveries</button>}
      </Panel>}
      {journal && <Panel className={css.stack}>
        <h2>Outstanding drafts</h2>
        {!journal.items.length && <p>No supplier bills recorded yet.</p>}
        {journal.items.map(b=><article className={css.row} key={b.id}>
          <div><strong>{b.supplierName} · {b.reference}</strong><small>{b.orderNumber} · {b.branchName}</small></div>
          <div><small>Due</small>{b.dueDate}</div>
          <div><small>Draft amount</small>{b.currency} {display(b.totalMinor,b.exponent)}</div>
          <Status value={b.comparison}/>
          <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
            const data=await api.getSupplierBill(b.id,opt);
            if(!opt.signal.aborted){clear();view(data);}
          })}>Open {b.number}</button>
        </article>)}
        {journal.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const next=await api.listSupplierBills({cursor:journal.nextCursor!},opt);
          if(!opt.signal.aborted)show({...next,items:[...journal.items,...next.items]});
        })}>More drafts</button>}
      </Panel>}
    </div>
  </main>;
}
