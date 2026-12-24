"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { PlannedPoDetail, PlannedPoDraft, PoPage, PoOptions, PoReceipt, SupplierSummary } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { useNavigationGuard } from "../navigation/context";
import { WorkspaceHeader } from "../navigation/workflows";
import { Editor, display } from "./editor";
import type { CartonProps } from "./carton-review";
import { Review, Badge } from "./review";
import styles from "../workspace.module.css";
import css from "./orders.module.css";

type Access={signal:AbortSignal;csrfToken:string;workspaceContextVersion:number};
type Work=(api:BusinessOSApiClient,access:Access)=>Promise<void>;
type Save=(api:BusinessOSApiClient,access:Access & {idempotencyKey:string;ifMatch:string})=>Promise<PoReceipt>;

export function PurchaseOrders() {
  const [business,identify]=useState("");
  const [options,configure]=useState<PoOptions>();
  const [page,list]=useState<PoPage>();
  const [search,query]=useState("");
  const [order,select]=useState<PlannedPoDetail>();
  const [editing,edit]=useState(false);
  const [vendors,setVendors]=useState<SupplierSummary[]>([]);
  const [more,hasMore]=useState(false);
  const [branch,setBranch]=useState("");
  const [busy,wait]=useState(true);
  const [error,report]=useState("");
  const [notice,notify]=useState("");
  const [pending,retry]=useState<Work>();
  const [stale,markStale]=useState(false);
  const active=useRef("");
  const request=useRef<AbortController|null>(null);
  const alert=useRef<HTMLParagraphElement>(null);
  const canLeave=()=>!busy && (!editing || window.confirm("Discard unsaved purchase order changes?"));
  useNavigationGuard(canLeave);
  const clear=useCallback(()=>{
    active.current="";identify("");configure(undefined);list(undefined);query("");select(undefined);edit(false);
    setVendors([]);setBranch("");retry(undefined);markStale(false);notify("");
  },[]);
  const run=useCallback(async (work:Work,check=false)=>{
    if (request.current) return;
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    wait(true);
    if (!check) {report("");notify("");}
    try {
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,spaces]=await Promise.all([api.getOwnerSession({signal}),api.listWorkspaces({},{signal})]);
      if (signal.aborted) return;
      const ctx=spaces.activeContext;
      if (!ctx || session.state!=="ACTIVE") {
        clear();report("Choose an active workspace and sign in again.");return;
      }
      const key=JSON.stringify([ctx.tenantId,ctx.membershipId,ctx.contextVersion,session.userId,session.assurance]);
      if (active.current && active.current!==key) {
        clear();report("Workspace or access changed. Refresh purchase orders.");return;
      }
      active.current=key;
      identify(spaces.items.find(item=>item.membershipId===ctx.membershipId)?.displayName??"");
      await work(api,{workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken,signal});
    } catch(e) {
      if (signal.aborted) return;
      const err=e instanceof ApiError?e:undefined;
      if (check || err && [401,403].includes(err.status)) {
        clear();report("Purchase orders require an active workspace and authorized owner access.");
      } else {
        const field=err?.envelope.details.field;
        if (err?.status===409) markStale(true);
        report(err?.status===409?err.message:err?.status===404?"Order, branch, supplier or item unavailable. Refresh and check your selection.":
          typeof field==="string"?"Check "+field+".":err?.status===429?"Please wait a minute before retrying.":
          "Purchase orders are temporarily unavailable. Try again.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    } finally {
      if (request.current===controller) {request.current=null;wait(false);}
    }
  },[clear]);
  const refresh=useCallback((q="",cursor?:string,initial?:string|null)=>run(async(api,access)=>{
    const [settings,rows]=await Promise.all([api.getPurchaseOptions({},access),api.listPurchaseOrders({q,cursor},access)]);
    if (access.signal.aborted) return;
    configure(settings);query(q);list(old=>cursor && old?{...rows,items:[...old.items,...rows.items]}:rows);
    const target=initial?await api.getPlannedPurchaseOrder(initial,{},access):undefined;
    if(!access.signal.aborted){select(target);edit(false);markStale(false);}
  }),[run]);
  useEffect(()=>{
    const reset=()=>{
      request.current?.abort();request.current=null;wait(false);clear();report("Workspace changed. Refresh purchase orders.");
    };
    const check=()=>void run(async(api,access)=>{await api.getPurchaseOptions({},access);},true);
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",reset);
    window.addEventListener("focus",check);
    window.addEventListener("online",check);
    void refresh("",undefined,new URLSearchParams(window.location.search).get("order"));
    return ()=>{
      channel?.close();window.removeEventListener("focus",check);window.removeEventListener("online",check);
      request.current?.abort();request.current=null;
    };
  },[clear,refresh,run]);

  function open(id:string,version?:number) {
    void run(async(api,access)=>{
      const result=await api.getPlannedPurchaseOrder(id,{version},access);
      if (!access.signal.aborted) {select(result);markStale(false);edit(false);}
    });
  }
  function suppliers(branchId:string,q="") {
    setBranch(branchId);setVendors([]);hasMore(false);
    if (branchId) void run(async(api,access)=>{
      const result=await api.lookupSuppliers({branchId,q,limit:50},access);
      if (!access.signal.aborted) {setVendors(result.items);hasMore(!!result.nextCursor);}
    });
  }
  function begin() {
    if (order?.status==="APPROVED" && !window.confirm("Saving this revision will withdraw approval and require a new review. Continue?")) return;
    void run(async(api,access)=>{
      const settings=await api.getPurchaseOptions({},access);
      const target=order?.branchId??(settings.branches.length===1?settings.branches[0]!.id:"");
      if (order && (order.currency!==settings.currency || order.exponent!==settings.exponent)) {
        report("Workspace currency changed. Cancel and create a new order in the current currency.");return;
      }
      const results=target?await api.lookupSuppliers({branchId:target,q:order?.supplierCode,limit:50},access):undefined;
      if (access.signal.aborted) return;
      if (order && !results?.items.some(v=>v.id===order.supplierId)) {
        report("The supplier is no longer available at this branch.");return;
      }
      configure(settings);setBranch(target);setVendors(results?.items??[]);hasMore(!!results?.nextCursor);
      edit(true);markStale(false);
    });
  }
  function find(q:string) {
    void run(async(api,access)=>{
      const result=await api.getPurchaseOptions({q},access);
      if (!access.signal.aborted) configure(old=>old?{...old,items:result.items,more:result.more}:old);
    });
  }
  function submit(save:Save) {
    const idempotencyKey=crypto.randomUUID();
    const work:Work=async(api,access)=>{
      let result:PoReceipt;
      try {
        result=await save(api,{...access,idempotencyKey,ifMatch:'"'+order?.version+'"'});
      } catch(e) {
        if (access.signal.aborted) return;
        if (!(e instanceof ApiError) || e.status>=500) {
          retry(()=>work);report("Save could not be confirmed. Retry the same request.");return;
        }
        retry(undefined);throw e;
      }
      if (access.signal.aborted) return;
      retry(undefined);edit(false);select(undefined);list(undefined);markStale(false);
      notify("Saved. Version "+result.version+".");
      const latest=await api.getPlannedPurchaseOrder(result.id,{},access);
      if (!access.signal.aborted) select(latest);
    };
    void run(work);
  }
  function saveDraft({reason,...body}:PlannedPoDraft & {reason:string}) {
    submit((api,access)=>{
      if (order) return body.cartons?api.revisePlannedPurchaseOrder(order.id,{...body,reason},access):api.revisePurchaseOrder(order.id,{...body,reason},access);
      const {signal,csrfToken,workspaceContextVersion,idempotencyKey}=access;
      const opts={signal,csrfToken,workspaceContextVersion,idempotencyKey};
      return body.cartons?api.createPlannedPurchaseOrder(body,opts):api.createPurchaseOrder(body,opts);
    });
  }
  const verify:CartonProps["verify"]=(box,code,done)=>{
    if (!order) return;
    void run(async(api,access)=>{
      try {
        const match=await api.verifyPurchaseCarton(order.id,box.cartonId,{code},access);
        if (access.signal.aborted) return;
        if (match.version!==order.version) {
          markStale(true);report("Order changed. Reload before checking labels.");return;
        }
        done(match.cartonId===box.cartonId);
      } catch(e) {
        if (access.signal.aborted) return;
        if (e instanceof ApiError && e.status===404) {done(false);return;}
        throw e;
      }
    });
  };
  const print:CartonProps["print"]=(box,reason,show)=>{
    if (!order) return;
    const idempotencyKey=crypto.randomUUID();
    const work:Work=async(api,access)=>{
      try {
        const result=await api.printPurchaseCarton(order.id,box.cartonId,{reason},
          {...access,idempotencyKey,ifMatch:'"'+order.version+'"'});
        if (access.signal.aborted) return;
        if (result.version!==order.version || result.cartonId!==box.cartonId || result.code!==box.code) {
          markStale(true);retry(undefined);report("Carton changed. Reload this order.");return;
        }
        retry(undefined);
        select({...order,cartons:order.cartons!.map(b=>b.cartonId===box.cartonId?{...b,printCount:b.printCount+1}:b)});
        notify("Label requested. Check the box after printing.");
        show(result.code);
      } catch(e) {
        if (access.signal.aborted) return;
        if (!(e instanceof ApiError) || e.status>=500) {
          retry(()=>work);report("Print request could not be confirmed. Retry the same request.");return;
        }
        retry(undefined);throw e;
      }
    };
    void run(work);
  };
  return <main className={styles.page}>
    <WorkspaceHeader title={editing?order?"Revise "+order.number:"New purchase order":order?order.number:"Purchase orders"}>
      {!editing && !pending && <>
        <button disabled={busy} onClick={()=>void refresh(search)}>{order?"All orders":"Refresh"}</button>
        {!order && options && <button disabled={busy || !options.branches.length} data-variant="primary" onClick={begin}>New order</button>}
      </>}
    </WorkspaceHeader>
    <p className={styles.notice} role="alert" ref={alert} tabIndex={-1}>{error}</p>
    <p className={styles.notice} role="status">{busy?"Checking purchase orders…":notice}</p>
    {pending && <button disabled={busy} onClick={()=>void run(pending)}>Retry save</button>}
    {stale && <button disabled={busy} onClick={()=>{if(canLeave()){if(order)open(order.id);else void refresh();}}}>Reload current data</button>}
    {!options && !busy && <Link href="/workspaces">Check workspace access</Link>}
    {options && (editing ? <Editor previous={order} options={options} busy={busy||!!pending} branchId={branch}
      vendors={vendors} changeBranch={suppliers} more={more} vendorSearch={q=>suppliers(branch,q)} find={find}
      save={saveDraft} cancel={()=>{if(canLeave()){edit(false);report("");markStale(false);}}}/> :
      order ? <Review business={business} print={print} verify={verify} key={order.id+":"+order.version} order={order} busy={busy||!!pending||stale} revise={begin}
        open={version=>open(order.id,version)} approve={()=>submit((api,a)=>api.approvePurchaseOrder(order.id,{},a))}
        cancel={reason=>submit((api,a)=>api.cancelPurchaseOrder(order.id,{reason},a))}
        close={body=>submit((api,a)=>api.closePurchaseOrder(order.id,body,a))}/> :
      <Panel className={css.stack}>
        <form className={css.actions} onSubmit={e=>{
          e.preventDefault();void refresh(String(new FormData(e.currentTarget).get("q")).trim());
        }}>
          <label>Find an order<input type="search" name="q" defaultValue={search} maxLength={120} placeholder="PO number or supplier"/></label>
          <button disabled={busy}>Search</button>
        </form>
        {!options.branches.length && <p>Set up an active branch before drafting orders.</p>}
        {page && !page.items.length && <p>{search?"No matching orders.":"No purchase orders yet. Select New order to draft one."}</p>}
        {page?.items.map(o=><article className={css.row} key={o.id}>
          <div><strong>{o.supplierName}</strong><small>{o.branchName}</small></div>
          <Badge status={o.status}/>
          <div><small>Expected</small>{o.expectedDate}</div>
          <div><small>Order total</small>{o.currency} {display(o.totalMinor,o.exponent)}</div>
          <button disabled={busy} onClick={()=>open(o.id)}>Open {o.number}</button>
        </article>)}
        {page?.nextCursor && <button disabled={busy} onClick={()=>void refresh(search,page.nextCursor!)}>Load more</button>}
      </Panel>)}
  </main>;
}
