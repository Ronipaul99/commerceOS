"use client";
import { TaskDialog } from "@businessos/ui-web";
import { InventoryTabs } from "../tabs";

import { WorkspaceHeader } from "../../navigation/workflows";
import { Panel } from "@businessos/ui-web";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { Hold, ReservationLine, ReservationReceipt } from "@businessos/api-contracts";
import styles from "../../workspace.module.css";
import local from "./holds.module.css";

type Access = {workspaceContextVersion:number; csrfToken:string};
type Context = {access:Access; name:string; owner:boolean; elevated:boolean};
type Intent = {key:string; sourceId:string; quantity:string; release?:Hold};
type Selection = {lines:ReservationLine[]; line?:ReservationLine; hold?:Hold; cursor?:string};
const api = ()=>new BusinessOSApiClient(window.location.origin,()=>"");
const date = (iso:string)=>new Date(iso).toLocaleString(undefined,{
  month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",timeZoneName:"short",
});
const labels = {ACTIVE:"Active",CONSUMED:"Allocated",RELEASED:"Released",EXPIRED:"Expired"};

export function StockHolds({adjustments=false}:{adjustments?:boolean}) {
  const commitment=adjustments?"Unavailable":"Allocated";
  const [context,setContext]=useState<Context>();
  const [selection,setSelection]=useState<Selection>();
  const [details, setDetails] = useState(false);
  const [release, setRelease] = useState(false);
  const [quantity,setQuantity]=useState("");
  const [pending,setPending]=useState<Intent>();
  const [receipt,setReceipt]=useState<ReservationReceipt>();
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(true);
  const [offline,setOffline]=useState(false);
  const [stale,setStale]=useState(false);
  const active=useRef(0);
  const running=useRef(false);
  const notice=useRef<HTMLParagraphElement>(null);
  const status=useRef<HTMLHeadingElement>(null);
  const {lines=[],line,hold,cursor}=selection??{};
  const clear=useCallback(()=>{
    setContext(undefined);setSelection(undefined);setQuantity("");setReceipt(undefined);
    setPending(undefined);setStale(false);setMessage("");
  },[]);

  const run=useCallback(async (action:(current:()=>boolean)=>Promise<void>)=>{
    if (running.current) return;
    const id=++active.current;
    const current=()=>active.current===id;
    running.current=true;setBusy(true);setMessage("");
    try { await action(current); }
    catch(error) {
      if(!current()) return;
      const failure=error instanceof ApiError ? error : undefined;
      if(failure && ([401,403,404].includes(failure.status) || failure.envelope.code==="VERSION_CONFLICT")){
        clear();
        setMessage(failure.status===401 ? "Sign in again to view holds." : "Access changed. Reopen the workspace to check your permissions.");
      }else{
        setStale(true);
        setMessage(failure?.status===503 ? "Hold settings or stock records are unavailable. Check with the workspace owner."
          :failure?.status===429 ? "Too many requests. Wait a moment and refresh."
          :failure?.envelope.message ?? "Could not confirm the latest status. Check your connection.");
      }
      requestAnimationFrame(()=>notice.current?.focus());
    }finally{if(current()){running.current=false;setBusy(false);}}
  },[clear]);

  const read=useCallback(async (access:Access,current:()=>boolean,sourceId?:string,after?:string,reset=false)=>{
    const client=api();
    const page=await client.listAvailability({limit:25,cursor:after},access);
    const selected=sourceId ? page.items.find(item=>item.sourceId===sourceId) : page.items[0];
    if(sourceId && !selected){
      if(current()) {clear();setMessage("This line is no longer assigned. Reopen the workspace.");}
      return;
    }
    const history=selected ? await client.listReservations({sourceId:selected.sourceId},access) : undefined;
    if(!current()) return;
    setSelection({lines:page.items,line:selected,hold:history?.items[0],cursor:after});
    setNext(page.nextCursor??undefined);
    if(reset) {setQuantity(selected?.onePiece?"1":"");setReceipt(undefined);}
    setStale(false);
  },[clear]);
  const [next,setNext]=useState<string>();
  const open=useCallback(()=>{
    active.current++;running.current=false;clear();
    void run(async current=>{
      const client=api();
      const [workspaces,session]=await Promise.all([client.listWorkspaces({}),client.getOwnerSession()]);
      if(!current()) return;
      if(!workspaces.activeContext || session.state!=="ACTIVE"){setMessage("Sign in and select a workspace to view holds.");return;}
      const access={workspaceContextVersion:workspaces.activeContext.contextVersion,csrfToken:session.csrfToken};
      const summary=await client.getCurrentWorkspace(access);
      if(!current()) return;
      setContext({access,name:summary.tenant.displayName,owner:summary.membership.kind==="OWNER",elevated:session.assurance==="ELEVATED"});
      await read(access,current,undefined,undefined,true);
    });
  },[clear,read,run]);

  const refresh=useCallback(()=>{
    if(context) void run(current=>read(context.access,current,line?.sourceId,cursor));
  },[context,cursor,line,read,run]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?undefined:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",open);
    open();
    return ()=>{active.current++;running.current=false;channel?.close();};
  },[open]);
  useEffect(()=>{
    const network=()=>{setOffline(!navigator.onLine);if(navigator.onLine) refresh();else setStale(true);};
    setOffline(!navigator.onLine);
    window.addEventListener("online",network);window.addEventListener("offline",network);window.addEventListener("focus",refresh);
    const delay=hold?.state==="ACTIVE" ? Date.parse(hold.expiresAt)-Date.parse(hold.checkedAt) : undefined;
    const timer=delay===undefined ? undefined : window.setTimeout(refresh,Math.min(2147483647,delay+50));
    return ()=>{
      window.clearTimeout(timer);
      window.removeEventListener("focus",refresh);window.removeEventListener("online",network);window.removeEventListener("offline",network);
    };
  },[hold,refresh]);

  useEffect(()=>{setDetails(false);setRelease(false);},[hold?.id,hold?.state]);

  function submit(intent:Intent) {
    if (!context || !line || offline || !navigator.onLine || busy) return;
    if(!pending && !intent.release && !window.confirm((intent.release?"Release ":"Hold ")+intent.quantity+" "+line.unit+" of "+line.sku+
      " at "+line.branchLabel+" / "+line.locationLabel+(intent.release?"?":" for "+line.ttlSeconds+" seconds?"))) return;
    setPending(intent);
    void run(async current=>{
      const access={...context.access,idempotencyKey:intent.key};
      try {
        const result=intent.release ? await api().releaseReservation(intent.release.id,
          {expectedVersion:intent.release.version,reasonCode:"CANCELLED"},access) :
          await api().reserveStock({sourceId:intent.sourceId,quantity:intent.quantity},access);
        if(!current()) return;
        setReceipt(result);setPending(undefined);setStale(true);
      }catch(error){
        if(current() && error instanceof ApiError && error.status<500){
          setPending(undefined);
          if(error.status===409 && error.envelope.code!=="VERSION_CONFLICT"){
            await read(context.access,current,intent.sourceId,cursor);
            if(current()){setMessage(error.envelope.message);requestAnimationFrame(()=>notice.current?.focus());}
            return;
          }
          if(error.status===422 || error.status===400){
            setMessage(error.envelope.message);requestAnimationFrame(()=>notice.current?.focus());return;
          }
        }
        throw error;
      }
      await read(context.access,current,intent.sourceId,cursor);
      if(current()) requestAnimationFrame(()=>status.current?.focus());
    });
  }
  const disabled=busy || offline || !!pending;
  const choose=(source?:string,page?:string)=>{
    if(context) void run(current=>read(context.access,current,source,page,true));
  };
  return <main className={styles.page} aria-labelledby="title">
    <WorkspaceHeader title="Inventory" description="Review stock reserved for assigned lines." titleId="title">
      <button type="button" disabled={busy||offline} onClick={refresh}>Refresh stock</button>
    </WorkspaceHeader>
    <InventoryTabs/>
    <p className={styles.notice} role="alert" ref={notice} tabIndex={-1}>{message}</p>
    <div className={styles.notice} role="status">{offline?"Offline. Reconnect to check stock.":busy?"Checking stock...":
      pending?"Delivery uncertain. Retry the same request to confirm it.":stale?"Stock view is stale. Refresh before continuing.":""}</div>
    {pending && <button type="button" disabled={busy||offline} onClick={()=>submit(pending)}>Retry same request</button>}
    {!context && !busy && <button type="button" onClick={open}>Retry access</button>}
    {context && <div className={styles.details}>
      {!!lines.length && <Panel className={styles.scope} aria-label="Hold source">
          {!!lines.length && <label>Assigned line<select disabled={disabled} value={line?.sourceId}
            onChange={e=>choose(e.target.value,cursor)}>
            {lines.map(l=><option key={l.sourceId} value={l.sourceId}>{l.sku} / {l.sourceId.slice(0,8)}</option>)}
          </select></label>}

                  {line && <strong>{line.branchLabel} / {line.locationLabel}</strong>}
        </Panel>}
      <Panel className={styles.panel} aria-labelledby="stock">
        <h2 id="stock">Available stock</h2>

        {selection && !lines.length && <p>No assigned lines. Ask the workspace owner to check your access.</p>}
        {cursor && <button type="button" disabled={disabled} onClick={()=>choose()}>First lines</button>}
        {next && <button type="button" disabled={disabled} onClick={()=>choose(undefined,next)}>More lines</button>}
        {line && <>
          <div className={styles.subject}><strong>{line.sku}</strong><span>{line.available ?? "Unknown"} {line.unit} available</span></div>
          <table className={local.table} aria-label={"Quantities in "+line.unit}>
            <thead><tr><th scope="col">On hand</th><th scope="col">Held</th><th scope="col">{commitment}</th><th scope="col">Available</th></tr></thead>
            <tbody><tr>{[line.onHand,line.reserved,line.allocated,line.available].map((value,i)=>
              <td key={i}>{value===null?"Unknown":value+" "+line.unit}</td>)}</tr></tbody>
          </table>
          <dl className={local.mobile}>{[["On hand",line.onHand],["Held",line.reserved],[commitment,line.allocated],["Available",line.available]].map(([label,value])=>
            <div key={label}><dt>{label}</dt><dd>{value===null?"Unknown":value+" "+line.unit}</dd></div>)}</dl>
          <p>Checked {date(line.checkedAt)}</p>
          {line.status==="MISMATCH" ? <p>Stock needs review. Give the owner line {line.sourceId}.</p>
            : line.available==="0" && hold?.state!=="ACTIVE" && <p>No available stock. Choose another line or refresh later.</p>}
        </>}
      </Panel>
      <Panel className={styles.panel} aria-labelledby="status" aria-live="polite">
        <h2 id="status" ref={status} tabIndex={-1}>{hold?labels[hold.state]+" hold":"Hold stock"}</h2>
        {receipt && <p>Confirmed receipt / {labels[receipt.reservation.state]} at {date(receipt.reservation.checkedAt)}{!hold && " / "+receipt.reservation.id}</p>}
        {context.owner && !context.elevated && <p><Link href="/account">Verify with a passkey</Link> to hold or release stock.</p>}
        {line && !hold && <>
          <p>Hold duration / {line.ttlSeconds} seconds</p>
          {!line.canHold && <p>New holds are unavailable for this line.</p>}
          <form className={styles.form} onSubmit={e=>{
            e.preventDefault();submit({key:crypto.randomUUID(),quantity,sourceId:line.sourceId});
          }}>
            <label>Quantity ({line.unit})<input required inputMode="decimal" maxLength={25} value={quantity}
              disabled={disabled||!line.canHold} readOnly={line.onePiece} onChange={e=>{setQuantity(e.target.value);setMessage("");}} /></label>
            <button data-variant="primary" disabled={disabled||stale||!line.canHold||!line.available||line.available==="0"||!quantity}>Hold stock</button>
          </form>
        </>}
        {hold && line && <>
          <div className={styles.list}><div className={styles.actions}>
            <strong>{line.sku}</strong><span>{line.branchLabel} / {line.locationLabel}</span>
            <strong>{hold.quantity} {hold.unit}</strong><span>{labels[hold.state]}</span>
            <button type="button" data-variant="ghost" onClick={()=>setDetails(true)}>View hold</button>
          </div></div>
          {details && <TaskDialog title="Stock hold" drawer onDismiss={()=>setDetails(false)}>
            {offline && <p role="alert">Reconnect to release stock.</p>}
            {stale && !offline && <button onClick={refresh} disabled={busy}>Refresh stock</button>}
            <h3>{line.sku}</h3><p>{line.branchLabel} / {line.locationLabel}</p>
            <p>Held quantity {hold.quantity} {hold.unit}</p><p>Hold ID / {hold.id}</p>
            <p>{labels[hold.state]} / Expires {date(hold.expiresAt)}</p>
            {hold.state==="ACTIVE" && line.canRelease && <button type="button" data-variant="primary" disabled={disabled||stale||line.status==="MISMATCH"}
              onClick={()=>{setDetails(false);setRelease(true);}}>Release hold</button>}
          </TaskDialog>}
          {release && hold.state==="ACTIVE" && line.canRelease && <TaskDialog title="Release this hold?" onDismiss={()=>setRelease(false)}>
            <p>Release {hold.quantity} {hold.unit} of {line.sku} at {line.branchLabel} / {line.locationLabel}?</p>
            <p>This releases the reserved stock for the assigned line.</p>
            <div className="ads-task-actions"><button onClick={()=>setRelease(false)}>Cancel</button>
              <button data-variant="primary" disabled={disabled||stale||line.status==="MISMATCH"} onClick={()=>{
                setRelease(false);submit({key:crypto.randomUUID(),sourceId:line.sourceId,quantity:hold.quantity,release:hold});
              }}>Release hold</button></div>
          </TaskDialog>}
          {hold.state==="ACTIVE" ? <>
            <p><strong>Expires {date(hold.expiresAt)}</strong></p>
          </> : <p>{hold.terminalAt && date(hold.terminalAt)} {hold.expiryPending && " / Expiry recording pending."} Choose a new line for another hold.</p>}
        </>}
      </Panel>
    </div>}
  </main>;
}
