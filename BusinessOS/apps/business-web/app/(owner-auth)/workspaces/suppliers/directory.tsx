"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { SupplierDetail, SupplierOptions, SupplierPage, SupplierWrite } from "@businessos/api-contracts";
import { Panel, StatusBadge } from "@businessos/ui-web";
import { WorkspaceHeader } from "../navigation/workflows";
import { Editor } from "./editor";
import styles from "../workspace.module.css";
import css from "./suppliers.module.css";

type Filter = { q: string; branchId: string; status: "" | "ACTIVE" | "ARCHIVED"; lookup: boolean };
const empty: Filter = { q:"",branchId:"",status:"",lookup:false };
type Command = { body: SupplierWrite; key: string; id?: string; version?: number };
type Action = { kind:"list"; filter:Filter; cursor?:string } | { kind:"open"; id:string }
  | { kind:"export"; filter:Filter } | { kind:"write"; command:Command } | { kind:"check" };
const first = {kind:"list",filter:empty} as const;

export function Directory() {
  const [options,setOptions] = useState<SupplierOptions>();
  const [page,setPage] = useState<SupplierPage>();
  const [filter,setFilter] = useState(empty);
  const [record,edit] = useState<SupplierDetail | "new">();
  const [pending,retry] = useState<Command>();
  const [duplicate,warn] = useState<string>();
  const [busy,setBusy] = useState(true);
  const [notice,notify] = useState("");
  const [error,report] = useState("");
  const [stale,markStale] = useState(false);
  const selection = useRef("");
  const request = useRef<AbortController | null>(null);
  const background = useRef<AbortController | null>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const clear = useCallback(() => {
    edit(undefined); setPage(undefined); setOptions(undefined); retry(undefined);
    notify(""); warn(undefined); markStale(false); setFilter(empty); selection.current="";
  },[]);
  const run = useCallback(async (action:Action) => {
    if (request.current) {
      if (action.kind==="check" || request.current!==background.current) return;
      request.current.abort();
    }
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    const checking = action.kind==="check";
    background.current = checking ? controller : null;
    if (!checking) {setBusy(true);report("");notify("");}
    let saved = false;
    try {
      const api = new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,list] = await Promise.all([api.getOwnerSession({signal}),api.listWorkspaces({},{signal})]);
      if (signal.aborted) return;
      const active = list.activeContext;
      if (!active || session.state!=="ACTIVE") {
        clear();report("Sign in and select an active workspace to continue.");return;
      }
      const key = JSON.stringify([session.userId,active.tenantId,active.membershipId,active.contextVersion,session.assurance]);
      if (selection.current && selection.current!==key) {
        clear();report("Workspace or access changed. Refresh the directory.");return;
      }
      selection.current=key;
      const access = {signal,workspaceContextVersion:active.contextVersion,csrfToken:session.csrfToken};
      if (checking || !options || action.kind==="list" && !action.cursor) {
        const next = await api.getSupplierOptions(access);
        if (signal.aborted) return;
        if (options?.canManage && !next.canManage) {
          clear();report("Access changed. Refresh the directory.");return;
        }
        setOptions(next);
      }
      if (checking) return;
      if (action.kind==="open") {
        const detail = await api.getSupplier(action.id,access);
        if (!signal.aborted) {edit(detail);warn(undefined);markStale(false);}
        return;
      }
      if (action.kind==="write") {
        const {body,id,version,key:idempotencyKey} = action.command;
        const headers = {...access,idempotencyKey};
        const receipt = id ? await api.updateSupplier(id,body,{...headers,ifMatch:'"'+version+'"'})
          : await api.createSupplier(body,headers);
        if (signal.aborted) return;
        saved=true;
        edit(undefined);retry(undefined);warn(undefined);setPage(undefined);
        notify(body.name+" "+(receipt.status==="ARCHIVED" ? "archived." : id ? "updated." : "added."));
      }
      const f = action.kind==="write" ? empty : action.filter;
      const query = {q:f.q || undefined,branchId:f.branchId || undefined,status:f.status || undefined};
      if (action.kind==="export") {
        const file = await api.exportSuppliers(query,access);
        if (signal.aborted) return;
        const url=URL.createObjectURL(new Blob([file],{type:"text/csv;charset=utf-8"}));
        const link=document.createElement("a");
        link.href=url;link.download="suppliers.csv";link.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),1000);
        notify("CSV prepared. Private fields are excluded.");
        return;
      }
      const cursor=action.kind==="list" ? action.cursor : undefined;
      if (!cursor) {setFilter(f);setPage(undefined);}
      const result = f.lookup ? await api.lookupSuppliers({branchId:f.branchId,q:query.q,cursor},access)
        : await api.listSuppliers({...query,cursor},access);
      if (!signal.aborted) setPage(previous=>cursor && previous ? {...result,items:[...previous.items,...result.items]} : result);
    } catch (err) {
      if (signal.aborted) return;
      const failure = err instanceof ApiError ? err : undefined;
      if (checking || failure && [401,403,404].includes(failure.status)) {
        clear();report("Supplier access is unavailable. Check your workspace, branch or account access.");
      } else if (saved) report("Saved. Refresh to load the latest supplier list.");
      else if (action.kind==="write" && (!failure || failure.status>=500)) {
        retry(action.command);report("Save could not be confirmed. Retry the same request.");
      } else {
        if (action.kind==="write") {
          retry(undefined);warn(failure?.envelope.code==="SUPPLIER_DUPLICATE" ? action.command.body.name : undefined);
          markStale(failure?.envelope.code==="VERSION_CONFLICT");
        }
        const field = failure?.envelope.details.field;
        report(failure?.status===429 ? "Too many requests. Wait a minute and retry." :
          failure?.status===409 ? failure.message : typeof field==="string" ? "Check the value for "+field+"." :
          "Suppliers are temporarily unavailable. Try again.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    } finally {
      if (request.current===controller) {request.current=null;setBusy(false);}
    }
  },[clear,options]);

  const latest = useRef(run);
  useEffect(()=>{latest.current=run;},[run]);
  useEffect(()=>{
    const reset=()=>{
      request.current?.abort(); request.current=null;clear();setBusy(false);
      notify("");report("Workspace changed. Refresh the directory.");
    };
    const check=()=>void latest.current({kind:"check"});
    const channel = typeof BroadcastChannel==="undefined" ? null : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",reset);
    window.addEventListener("focus",check);
    window.addEventListener("online",check);
    void latest.current(first);
    return ()=>{
      request.current?.abort(); request.current=null;channel?.close();
      window.removeEventListener("focus",check);window.removeEventListener("online",check);
    };
  },[clear]);
  function close(){
    edit(undefined);retry(undefined);warn(undefined);report("");markStale(false);
  }
  function save(body:SupplierWrite) {
    const existing = record && record!=="new" ? {id:record.id,version:record.version} : {};
    void run({kind:"write",command:pending ?? {body,key:crypto.randomUUID(),...existing}});
  }
  const branchName=(id:string)=>options?.branches.find(b=>b.id===id)?.name ?? "Archived branch";
  return <main className={styles.page}>
    <WorkspaceHeader title={record==="new" ? "New supplier" : record ? record.name : "Suppliers"}
      description={record ? "Manage purchasing details and private contacts." : undefined}>
      {!record && <>
        <button disabled={busy} onClick={()=>void run({kind:"list",filter})}>Refresh</button>
        {options?.canManage && <>
          <button disabled={busy || !page?.items.length} onClick={()=>void run({kind:"export",filter})}>Export CSV</button>
          <button data-variant="primary" disabled={busy || !options.branches.length}
            onClick={()=>{report("");notify("");edit("new");}}>New supplier</button>
        </>}
      </>}
    </WorkspaceHeader>
    <p className={styles.notice} role="alert" tabIndex={-1} ref={alert}>{error}</p>
    <p className={styles.notice} role="status">{busy ? "Updating supplier information…" : notice}</p>
    {!options && !busy && <Link href="/workspaces">Choose workspace</Link>}
    {record && options ? <>
      {stale && record!=="new" && <button disabled={busy} onClick={()=>{
        if(window.confirm("Discard your draft and load the current supplier?"))void run({kind:"open",id:record.id});
      }}>Reload supplier</button>}
      <Editor key={record==="new"?"new":record.id+":"+record.version} record={record} options={options} busy={busy}
        duplicate={duplicate} uncertain={!!pending} save={save} close={close}/>
    </> : options && <Panel className={css.directory}>
      {!options.canManage && <p>Read-only access. <Link href="/account">Verify your account</Link> to manage suppliers.</p>}
      {!options.branches.length && <p>Add an active branch before creating suppliers.</p>}
      <form className={css.filters} key={JSON.stringify(filter)} onSubmit={e=>{
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const status = String(data.get("status"));
        const branchId = String(data.get("branchId"));
        if (status==="LOOKUP" && !branchId) {report("Choose a branch for purchase lookup.");return;}
        void run({kind:"list",filter:{branchId,q:String(data.get("q")).trim(),lookup:status==="LOOKUP",
          status:status==="ARCHIVED"?"ARCHIVED":status ? "ACTIVE":""}});
      }}>
        <label>Search suppliers<input type="search" name="q" maxLength={120} placeholder="Name or code" defaultValue={filter.q}/></label>
        <label>Branch<select name="branchId" defaultValue={filter.branchId}>
          <option value="">All branches</option>
          {options.branches.map(b=><option key={b.id} value={b.id}>{b.name} · {b.code}</option>)}
        </select></label>
        <label>View<select name="status" defaultValue={filter.lookup?"LOOKUP":filter.status}>
          <option value="">All suppliers</option><option value="ACTIVE">Active</option>
          <option value="ARCHIVED">Archived</option><option value="LOOKUP">Purchase lookup</option>
        </select></label>
        <button disabled={busy}>Apply filters</button>
        {(filter.branchId || filter.status || filter.q) && <button type="button" disabled={busy} onClick={()=>void run(first)}>Clear</button>}
      </form>
      <h2>{filter.lookup ? "Available for purchase at "+branchName(filter.branchId) : "Supplier directory"}</h2>
      {page && !page.items.length && <p>{filter.q || filter.status || filter.branchId ? "No suppliers match these filters." :
        "No suppliers yet. Add your first supplier to record terms and branch availability."}</p>}
      {page?.items.map(item=><article className={css.row} key={item.id}>
        <div><h3>{item.name}</h3><small>{item.code}</small></div>
        <div><small>Branches</small>{item.branchIds.map(branchName).join(", ")}</div>
        <div><small>Payment terms</small>{item.paymentTerms || "Not recorded"}</div>
        <div><small>Lead time</small>{item.leadTimeDays===null ? "Not recorded" : item.leadTimeDays+" days"}</div>
        <StatusBadge tone={item.status==="ACTIVE"?"success":"neutral"}>{item.status==="ACTIVE"?"Active":"Archived"}</StatusBadge>
        {options.canManage && <button disabled={busy} aria-label={"View "+item.name+" "+item.code}
          onClick={()=>void run({kind:"open",id:item.id})}>View details</button>}
      </article>)}
      {page?.nextCursor && <button disabled={busy} onClick={()=>void run({kind:"list",filter,cursor:page.nextCursor!})}>Load more</button>}
    </Panel>}
  </main>;
}
