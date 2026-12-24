"use client";
import { BarcodeLookup, TaskDialog } from "@businessos/ui-web";
import { InventoryTabs } from "../tabs";

import { WorkspaceHeader } from "../../navigation/workflows";
import { Panel } from "@businessos/ui-web";

import Link from "next/link";
import {useCallback,useEffect,useRef,useState} from "react";
import {ApiError,BusinessOSApiClient} from "@businessos/api-client";
import type {AdjustmentPosition,AdjustmentReview,AdjustmentInput,AdjustmentSource,AdjustmentEntry,
  AdjustmentReceipt,QuarantineRecord} from "@businessos/api-contracts";
import styles from "../../workspace.module.css";
import local from "./desk.module.css";

class RequestUnavailable extends Error {}
class NoBarcodeMatch extends Error {}
type ExactPosition = Pick<AdjustmentPosition,"branchId"|"locationId"|"variantId"|"sku">;
const noMatch = "No matching item at this location. Check the barcode or select an item manually.";
type Kind=AdjustmentInput["kind"];
type Access={workspaceContextVersion:number;csrfToken:string};
type Context={name:string;owner:boolean;elevated:boolean;access:Access};
type Command={key:string;body:AdjustmentInput}|{key:string;item:AdjustmentReview;tag:string;decision:"approve"|"reject"|"cancel"};
type View={context:Context;positions:AdjustmentPosition[];position?:AdjustmentPosition;requests:AdjustmentReview[];
  sources:AdjustmentSource[];entries:AdjustmentEntry[];lots:QuarantineRecord[];checkedAt:string;kind:Kind;
  item?:AdjustmentReview;tag:string};
type Selection={position?:string;exact?:ExactPosition;kind?:Kind;id?:string;movement?:string};
const kinds={QUARANTINE:"Report damage",DAMAGED_INBOUND:"Receive damaged item",WRITE_OFF:"Write off",CORRECTION:"Correct entry"};
const statuses={PENDING:"Awaiting review",POSTED:"Posted",REJECTED:"Rejected",CANCELLED:"Withdrawn"};
const label=(code:string)=>code.replaceAll("_"," ").toLowerCase();
const when=(s:string)=>new Date(s).toLocaleString();
const keyOf=(p:AdjustmentPosition)=>p.variantId+p.locationId;
const scaled=(s:string)=>BigInt(s.split(".")[0]!+(s.split(".")[1]??"").padEnd(8,"0"));
const api=()=>new BusinessOSApiClient(window.location.origin,()=>"");
async function pages<T>(load:(cursor?:string)=>Promise<{items:T[];nextCursor:string|null}>){
  const items:T[]=[];
  let cursor:string|undefined;
  do{
    const page=await load(cursor);
    items.push(...page.items);cursor=page.nextCursor??undefined;
  }while(cursor);
  return items;
}

async function start(){
  const client=api();
  const [workspaces,session]=await Promise.all([client.listWorkspaces({}),client.getOwnerSession()]);
  if(!workspaces.activeContext || session.state!=="ACTIVE")return;
  const access={workspaceContextVersion:workspaces.activeContext.contextVersion,csrfToken:session.csrfToken};
  const current=await client.getCurrentWorkspace(access);
  return {name:current.tenant.displayName,owner:current.membership.kind==="OWNER",elevated:session.assurance==="ELEVATED",access};
}
async function read(context:Context,selection:Selection,scan?:{signal:AbortSignal;previous:AdjustmentPosition}):Promise<View>{
  const client=api(), access=scan?{...context.access,signal:scan.signal}:context.access;
  const positions=context.owner?await pages<AdjustmentPosition>(cursor=>client.listAdjustmentPositions({cursor},access)):[];
  const exact=selection.exact;
  let position:AdjustmentPosition|undefined;
  if(exact){
    // A scan must never fall back to another site or to the first available item.
    if(scan && !positions.some(p=>keyOf(p)===keyOf(scan.previous) && p.branchId===scan.previous.branchId))
      throw new RequestUnavailable();
    const matches=positions.filter(p=>p.branchId===exact.branchId && p.locationId===exact.locationId &&
      p.variantId===exact.variantId && p.sku===exact.sku);
    if(matches.length!==1)throw scan?new NoBarcodeMatch():new RequestUnavailable();
    position=matches[0];
  }else position=positions.find(p=>keyOf(p)===selection.position)??positions[0];
  const scope=position?{branchId:position.branchId,locationId:position.locationId,variantId:position.variantId}:{};
  const kind=selection.kind??"QUARANTINE";
  let checkedAt="";
  const requests=await pages<AdjustmentReview>(async cursor=>{
    const page=await client.listAdjustmentRequests({...scope,cursor},access);
    checkedAt=page.checkedAt;return page;
  });
  const id=selection.id??requests.find(r=>r.status==="PENDING")?.id??requests[0]?.id;
  let tag="";
  const detail=new BusinessOSApiClient(window.location.origin,()=>"",async (url,opts)=>{
    const response=await fetch(url,opts);tag=response.headers.get("ETag")??"";return response;
  });
  if(selection.id && !requests.some(request=>request.id===selection.id))throw new RequestUnavailable();
  const item=id?await detail.getAdjustmentRequest(id,access):undefined;
  const view={context,positions,position,requests,checkedAt,item,tag,kind};
  if(!position)return {...view,sources:[],lots:[],entries:[]};
  const {branchId,locationId,variantId}=position;
  const filter={branchId,locationId,variantId};
  const [sources,lots,entries]=await Promise.all([
    kind!=="QUARANTINE"?pages<AdjustmentSource>(cursor=>client.listAdjustmentSources({...filter,kind,cursor},access)):[],
    pages<QuarantineRecord>(cursor=>client.listQuarantine({...filter,cursor},access)),
    pages<AdjustmentEntry>(cursor=>client.listAdjustmentJournal({...filter,cursor},access)),
  ]);
  return {...view,sources,lots,entries};
}

async function send(command:Command,access:Access){
  const client=api();
  const options={...access,idempotencyKey:command.key};
  if("body" in command)return client.requestAdjustment(command.body,options);
  const {item:{id,version},decision,tag:ifMatch}=command;
  if(decision==="approve")return client.approveAdjustment(id,{version},{...options,ifMatch});
  if(decision==="cancel")return client.cancelAdjustment(id,{version,reasonCode:"WITHDRAWN"},{...options,ifMatch});
  return client.rejectAdjustment(id,{version,reasonCode:"REPORT_ERROR"},{...options,ifMatch});
}

export function AdjustmentDesk(){
  const [panel,setPanel]=useState<"report"|"review">();
  const [filter,setFilter]=useState("");
  const [view,setView]=useState<View>();
  const [quantity,setQuantity]=useState("");
  const [reference,setReference]=useState("");
  const [reason,setReason]=useState<"DAMAGED"|"DEFECTIVE">("DAMAGED");
  const [sourceId,setSource]=useState("");
  const [receipt,setReceipt]=useState<AdjustmentReceipt>();
  const [pending,setPending]=useState<Command>();
  const [busy,setBusy]=useState(true),[stale,setStale]=useState(false),[offline,setOffline]=useState(false);
  const [error,setError]=useState("");
  const scan=useRef<AbortController|null>(null);
  const [manualSelection,setManualSelection]=useState(0);
  const [lookup,setLookup]=useState<{pending?:boolean;error?:string;message?:string}>({});
  const resetLookup=useCallback(()=>{
    scan.current?.abort();
    scan.current=null;
    setLookup({});
  },[]);
  const generation=useRef(0),running=useRef(false);
  const selected=useRef<Selection>({});
  const notice=useRef<HTMLParagraphElement>(null),heading=useRef<HTMLHeadingElement>(null);
  const clear=useCallback(()=>{
    resetLookup();
    setView(undefined);setReceipt(undefined);setPending(undefined);setSource("");setQuantity("");setReference("");
    setReason("DAMAGED");setStale(false);setPanel(undefined);setFilter("");selected.current={};
  },[resetLookup]);
  const run=useCallback(async(context?:Context,choice?:Selection,command?:Command)=>{
    if(running.current)return;
    resetLookup();
    running.current=true;
    const epoch=++generation.current;
    const current=()=>epoch===generation.current;
    setBusy(true);setError("");
    let confirmed=false;
    try{
      const ctx=context??await start();
      if(!current())return;
      if(!ctx){clear();setError("Sign in and select a workspace to view adjustments.");return;}
      let selection=choice??selected.current;
      if(command){
        if(!navigator.onLine){setOffline(true);return;}
        setPending(command);
        const result=await send(command,ctx.access);
        if(!current())return;
        confirmed=true;setReceipt(result);setPending(undefined);setStale(true);
        setQuantity("");setReference("");setSource("");
        selection={...selection,id:result.requestId};
        selected.current=selection;
      }
      const next=await read(ctx,selection);
      if(!current())return;
      if(choice){
        setQuantity("");setReference("");setSource(choice.movement??"");setReceipt(undefined);
      }
      selected.current={exact:selection.exact,position:next.position?keyOf(next.position):undefined,kind:next.kind,id:next.item?.id};
      setView(next);setStale(false);
      if(command || choice?.id || (!context && !ctx.owner && next.item))setPanel("review");
      else if(choice?.movement)setPanel("report");
      if(command||choice?.id)requestAnimationFrame(()=>heading.current?.focus());
    }catch(e){
      if(!current())return;
      const failure=e instanceof ApiError?e:undefined;
      if(e instanceof RequestUnavailable || (failure && ([401,403,404].includes(failure.status)||failure.envelope.code==="VERSION_CONFLICT"))){
        clear();setError(failure?.status===401?"Sign in again to continue.":"Access or workspace changed. Reopen your workspace.");
      }else{
        if(command && failure && failure.status<500)setPending(undefined);
        setStale(!failure || ![400,422].includes(failure.status) || confirmed);
        setError(failure?.status===503?"Stock or review settings are unavailable. Check with the workspace owner.":
          failure?.envelope.message??"Could not confirm the latest stock. Check your connection.");
      }
      requestAnimationFrame(()=>notice.current?.focus());
    }finally{if(current()){setBusy(false);running.current=false;}}
  },[clear,resetLookup]);
  useEffect(()=>{
    const open=()=>{
      generation.current++;running.current=false;clear();
      const url=new URL(window.location.href);
      const movement=url.searchParams.get("movementId")??undefined;
      void run(undefined,{position:(url.searchParams.get("variantId")??"")+(url.searchParams.get("locationId")??""),
        id:url.searchParams.get("requestId")??undefined,movement,kind:movement?"CORRECTION":"QUARANTINE"});
    };
    const channel=typeof BroadcastChannel==="undefined"?undefined:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",open);open();
    return ()=>{scan.current?.abort();generation.current++;running.current=false;channel?.close();};
  },[clear,run]);
  const context=view?.context;
  useEffect(()=>{
    const refresh=()=>{if(context && navigator.onLine)void run(context);};
    const network=()=>{setOffline(!navigator.onLine);if(navigator.onLine)refresh();else {resetLookup();setStale(true);}};
    setOffline(!navigator.onLine);
    window.addEventListener("offline",network);window.addEventListener("online",network);window.addEventListener("focus",refresh);
    return ()=>{window.removeEventListener("offline",network);window.removeEventListener("online",network);window.removeEventListener("focus",refresh);};
  },[run,context,resetLookup]);

  const p=view?.position,item=view?.item,kind=view?.kind??"QUARANTINE";
  const source=view?.sources.find(s=>s.id===sourceId);
  const disabled=busy||offline||!!pending;
  const blocked=disabled||stale;
  const choose=(choice:Selection)=>void run(context,{
    position:selected.current.position,exact:choice.position?undefined:selected.current.exact,kind,...choice,
  });
  async function findPosition(code:string){
    if(!context?.owner || !p || opened || blocked || running.current || scan.current)return;
    const controller=new AbortController();
    scan.current=controller;
    const {signal}=controller;
    setLookup({pending:true});
    let checkingPositions=false;
    try{
      const {product,variantId}=await api().lookupCatalogBarcode({code},{...context.access,signal});
      if(signal.aborted)return;
      const variant=product.variants.find(v=>v.id===variantId);
      if(product.status!=="ACTIVE" || variant?.status!=="ACTIVE")throw new NoBarcodeMatch();
      const exact={branchId:p.branchId,locationId:p.locationId,variantId,sku:variant.sku};
      checkingPositions=true;
      const next=await read(context,{exact,kind},{signal,previous:p});
      if(signal.aborted || !next.position)return;
      const match=next.position;
      if(keyOf(match)!==keyOf(p)){
        if((quantity || reference || sourceId || reason!=="DAMAGED") &&
            !window.confirm("Discard the unsaved adjustment for "+p.sku+" and select "+match.sku+"?")){
          setLookup({message:"Draft kept. "+p.sku+" is still selected."});
          return;
        }
        setQuantity("");setReference("");setSource("");setReason("DAMAGED");setReceipt(undefined);
      }
      selected.current={position:keyOf(match),exact,kind,id:next.item?.id};
      setView(next);setError("");
      const available=match.available===null?"Stock needs review.":"Available "+match.available+" "+match.unit;
      setLookup({message:match.sku+" selected at "+match.branchLabel+" / "+match.locationLabel+". "+available});
    }catch(cause){
      if(signal.aborted)return;
      const failure=cause instanceof ApiError?cause:undefined;
      if(cause instanceof RequestUnavailable || (failure && ([401,403].includes(failure.status) ||
          failure.envelope.code==="VERSION_CONFLICT" || (checkingPositions && failure.status===404)))){
        clear();
        setError(failure?.status===401?"Sign in again to continue.":"Access or workspace changed. Reopen your workspace.");
        requestAnimationFrame(()=>notice.current?.focus());
      }else if(cause instanceof NoBarcodeMatch || failure?.status===404){
        setLookup({error:noMatch});
      }else{
        setLookup({error:failure?.status===429?"Wait a moment before scanning again.":
          failure?.status===409?"Stock changed. Refresh stock before scanning again.":
          "Could not check the item. Check your connection and try again."});
      }
    }finally{
      if(scan.current===controller)scan.current=null;
    }
  }

  function create(direct=false){
    if(!p||blocked||p.stockVersion===null||p.quarantineVersion===null||!p.allowedKinds.includes(kind))return;
    const base={branchId:p.branchId,locationId:p.locationId,variantId:p.variantId,expectedStockVersion:p.stockVersion,
      expectedQuarantineVersion:p.quarantineVersion,policyVersion:p.policyVersion};
    const prior=view?.requests.find(r=>r.kind===kind && (r.status==="REJECTED"||r.status==="CANCELLED")
      && r.reference===(source?.reference??reference.trim().toUpperCase()));
    const common={...base,...(prior?{replacesId:prior.id}:{})};
    let body:AdjustmentInput;
    if(kind==="QUARANTINE")body={...common,kind,reference,quantity,reasonCode:reason};
    else if(!source)return;
    else if(kind==="DAMAGED_INBOUND")body={...common,kind,inspectedLineId:source.id,reasonCode:source.reasonCode==="DAMAGED"?"DAMAGED":"DEFECTIVE"};
    else if(kind==="WRITE_OFF")body={...common,kind,quarantineId:source.id,reasonCode:"UNUSABLE",intent:direct?"CONFIRM_WRITE_OFF":"REQUEST_REVIEW"};
    else body={...common,kind,sourceId:source.id,sourceType:source.type==="MOVEMENT"?"MOVEMENT":"DISPOSITION",reasonCode:"ENTRY_ERROR"};
    if(window.confirm((direct?"Write off now":"Request review")+" for "+(source?.quantity??quantity)+" "+p.unit+
      " of "+p.sku+" at "+p.locationLabel+"? "+(kind==="QUARANTINE"?"These units will be unavailable during review.":kinds[kind])))
      void run(context,undefined,{key:crypto.randomUUID(),body});
  }
  function decide(decision:"approve"|"reject"|"cancel"){
    if(!item||!view?.tag||blocked)return;
    const confirm=decision==="reject"?"Confirm the report was incorrect and reject it":decision==="cancel"?"Withdraw this request":"Approve and post";
    if(window.confirm(confirm+" for "+item.quantity+" "+item.unit+" of "+item.sku+" at "+item.locationLabel+"?"))
      void run(context,undefined,{key:crypto.randomUUID(),item,tag:view.tag,decision});
  }
  const opened=!!view && ((panel==="review" && !!item)||(panel==="report" && !!p));
  const refreshButton=<button disabled={busy||offline} onClick={()=>void run(context)}>Refresh stock</button>;
  const messages=<>
    <p role="alert" tabIndex={-1} ref={notice} className={styles.notice}>{error}</p>
    <div role="status" className={styles.notice}>{offline?"Offline. Reconnect to review stock.":busy?"Updating stock...":
      pending?"Delivery uncertain. Retry the same request.":stale?"Stock view is stale. Refresh before posting.":""}</div>
    {pending&&<button disabled={busy||offline} onClick={()=>void run(context,undefined,pending)}>Retry same request</button>}
    {receipt&&<p className={styles.notice}>Confirmed receipt / {statuses[receipt.status]} / {receipt.requestId}</p>}
  </>;
  return <main className={styles.page} aria-labelledby="title">
    <WorkspaceHeader title="Inventory" titleId="title" description="Review stock changes and damaged stock.">
      {!opened && refreshButton}
      {p && <button disabled={blocked||lookup.pending} data-variant="primary" onClick={()=>{resetLookup();setPanel("report");}}>New adjustment</button>}
    </WorkspaceHeader>
    <InventoryTabs/>
    {!opened && messages}
    {view&&context&&<div className={local.desk}>
        {p&&<Panel className={styles.panel+" "+local.position} aria-labelledby="stock">
          <h2 id="stock">Stock position</h2>
          <div className={styles.form}><label>Item and location<select disabled={disabled} value={keyOf(p)}
            onChange={e=>{setManualSelection(n=>n+1);choose({position:e.target.value});}}>
            {view.positions.map(v=><option key={keyOf(v)} value={keyOf(v)}>{v.sku} / {v.branchLabel} / {v.locationLabel}</option>)}
          </select></label></div>
          {context.owner && !opened && <div className={local.lookup}>
            <BarcodeLookup key={manualSelection} className={local.scan} disabled={blocked}
              hint={"Select an item at "+p.branchLabel+" / "+p.locationLabel+". Stock stays unchanged."}
              pending={!!lookup.pending} error={lookup.error??""} onChange={resetLookup} onLookup={findPosition}/>
            <div role="status" aria-label="Adjustment barcode result" aria-atomic="true">{lookup.message}</div>
          </div>}
          <dl className={local.summary}>{[["Available",p.available],["On hand",p.onHand],["Held",p.reserved],["Allocated",p.allocated],
            ["Pending damage",p.pendingDamage],["Quarantined",p.quarantined]].map(([name,value])=>
            <div key={name}><dt>{name}</dt><dd>{value===null?"Unknown":value+" "+p.unit}</dd></div>)}</dl>
          {p.status==="MISMATCH"&&<p>Stock needs review. Contact the owner before posting.</p>}
          <p>Checked {when(view.checkedAt)}</p>
        </Panel>}

      <div className={styles.details}>
        {context.owner&& !p &&<p>No assigned stock locations. Check inventory permissions.</p>}
        <Panel className={styles.panel} aria-labelledby="requests">
          <div className={styles.actions}><h2 id="requests">Adjustment requests</h2>
            <select aria-label="Filter adjustment status" value={filter} onChange={e=>setFilter(e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(statuses).map(([value,text])=><option value={value} key={value}>{text}</option>)}
            </select></div>
          {filter && !view.requests.some(r=>r.status===filter) && <p>No requests with this status.</p>}
          {!view.requests.length&&<p>No requests yet.</p>}
          <ul className={styles.list}>{view.requests.filter(r=>!filter||r.status===filter).map(r=><li key={r.id} aria-current={item?.id===r.id}>
            <div><strong>{r.reference}</strong><p>{r.sku} / {r.branchLabel} / {r.locationLabel}</p></div>
            <span>{r.quantity} {r.unit}</span>
            <span>{statuses[r.status]}</span>
            <button data-variant="ghost" disabled={disabled} onClick={()=>choose({id:r.id})}>View request</button>
          </li>)}</ul>
        </Panel>
        {p&&<Journal entries={view.entries} lots={view.lots} open={id=>choose({id})} disabled={disabled}/>}
      </div>
      {opened && <TaskDialog drawer busy={busy} title={panel==="report"?"New adjustment":item?.canApprove?"Review adjustment":"Adjustment details"} onDismiss={()=>setPanel(undefined)}>
        {messages}
        {refreshButton}
        {panel==="review" && item&&<Panel className={styles.panel} aria-labelledby="review">
          <h2 id="review" data-initial-focus="" ref={heading} tabIndex={-1}>{statuses[item.status]}</h2>
          <strong className={styles.subject}>{kinds[item.kind]} / {item.reference}</strong>
          <dl className={local.review}>
            <div><dt>Stock item</dt><dd>{item.sku}</dd></div>
            <div><dt>Location</dt><dd>{item.branchLabel} / {item.locationLabel}</dd></div>
            <div><dt>Reported quantity</dt><dd>{item.quantity} {item.unit}</dd></div>
            <div><dt>Reason</dt><dd>{label(item.reasonCode)}</dd></div>
            <div><dt>Reported on</dt><dd>{when(item.submittedAt)}</dd></div>
          </dl>
          {item.status==="REJECTED"||item.status==="CANCELLED"?<p>No movement posted. {label(item.decisionReason??"")}</p>:
            <section><h3>{item.status==="POSTED"?"Posted stock impact":"Stock impact if approved"}</h3>
              <div className={styles.summary}><div>Sellable stock<strong>{item.effect.sellableDelta} {item.unit}</strong></div>
                <div>Quarantine<strong>{item.effect.quarantineDelta} {item.unit}</strong></div></div></section>}
          {item.status==="PENDING"&&<>
            {item.kind==="QUARANTINE"&&<p>Reported units are unavailable during review.</p>}
            {!item.canApprove&&<p>A different authorized manager must approve within their unit limit.</p>}
            <div className={local.buttons}>
              {item.canApprove&&<button data-variant="primary" disabled={blocked} onClick={()=>decide("approve")}>Approve and post</button>}
              {item.canReject&&<button data-variant="ghost" disabled={blocked} onClick={()=>decide("reject")}>Reject incorrect report</button>}
              {item.canCancel&&<button disabled={blocked} onClick={()=>decide("cancel")}>Withdraw request</button>}
            </div>
          </>}
          <p>Checked {when(item.checkedAt)}</p>
        </Panel>}
        {panel==="report" && p&&<Panel className={styles.panel+" "+local.fields} aria-labelledby="report">
          <h2 id="report">{p.sku} / {p.locationLabel}</h2><p>{p.available ?? "Unknown"} {p.unit} available</p>
          {!context.elevated&&<p><Link href="/account">Verify with a passkey</Link> before submitting.</p>}
          <form className={styles.form} onSubmit={e=>{e.preventDefault();create();}}>
            <label>Action<select value={kind} disabled={disabled} onChange={e=>choose({kind:e.target.value as Kind})}>
              {Object.entries(kinds).map(([key,text])=><option key={key} value={key}>{text}</option>)}
            </select></label>
            {kind==="QUARANTINE"?<>
              <label>Reason<select value={reason} disabled={disabled} onChange={e=>setReason(e.target.value as typeof reason)}>
                <option value="DAMAGED">Damaged</option><option value="DEFECTIVE">Defective</option></select></label>
              <label>Quantity ({p.unit})<input required value={quantity} inputMode="decimal" disabled={disabled}
                onChange={e=>setQuantity(e.target.value)}/></label>
              <label>Incident reference<input required value={reference} maxLength={64} disabled={disabled}
                onChange={e=>setReference(e.target.value)}/></label>
              <p>Reported units become unavailable until a manager reviews them.</p>
            </>:<>
              <label>Source<select required disabled={disabled} value={source?.id??""} onChange={e=>setSource(e.target.value)}>
                <option value="">Choose an entry</option>{view.sources.map(s=><option value={s.id} key={s.id}>
                  {s.reference} / {s.quantity} {s.unit} / {label(s.reasonCode)}</option>)}</select></label>
              {!view.sources.length&&<p>No eligible entries at this location.</p>}
              <p>{kind==="WRITE_OFF"?"Write off the full unusable quantity.":kind==="CORRECTION"?
                "Reverse the complete entry after an independent check.":"Damaged items go to quarantine only."}</p>
            </>}
            <button data-variant="primary" disabled={blocked||!p.allowedKinds.includes(kind)||(kind!=="QUARANTINE"?!source:p.available==="0")}>Request review</button>
            {kind==="WRITE_OFF"&&source&&p.writeOffReviewFrom&&scaled(source.quantity)<scaled(p.writeOffReviewFrom)&&
              <button type="button" disabled={blocked||!p.allowedKinds.includes(kind)} onClick={()=>create(true)}>Write off now</button>}
          </form>
        </Panel>}
      </TaskDialog>}
    </div>}
  </main>;
}

function Journal({entries,lots,open,disabled}:{entries:AdjustmentEntry[];lots:QuarantineRecord[];open:(id:string)=>void;disabled:boolean}){
  return <Panel className={styles.panel} aria-labelledby="journal">
    <h2 id="journal">Adjustment journal</h2>
    {!entries.length&&<p>No posted adjustments.</p>}
    {!!entries.length&&<table className={local.history}><thead><tr><th scope="col">Reference</th><th scope="col">Sellable</th>
      <th scope="col">Quarantine</th></tr></thead>
      <tbody>{entries.map(e=><tr key={e.id}><th scope="row"><button disabled={disabled} onClick={()=>open(e.adjustmentId)}>{e.reference}</button></th>
        <td>{e.signedSellable} {e.unit}</td><td>{e.signedQuarantine} {e.unit}</td></tr>)}</tbody></table>}
    <div className={local.compact}>{entries.map(e=><div key={e.id}>
      <button disabled={disabled} onClick={()=>open(e.adjustmentId)}>{e.reference}</button>
      <p>Sellable {e.signedSellable} {e.unit} / Quarantine {e.signedQuarantine} {e.unit}</p></div>)}</div>
    {entries.map(e=><details key={e.id}><summary>{e.reference} / {label(e.reasonCode)}</summary>
      <p>{when(e.postedAt)} / Entry {e.id}</p>{e.movementId&&<p>Movement {e.movementId}</p>}
      {e.reversesEntryId&&<p>Corrects {e.reversesEntryId}</p>}</details>)}
    <h2>Quarantine</h2>
    {!lots.length&&<p>No quarantine records.</p>}
    {lots.map(l=><p key={l.id}>{label(l.condition)} / {l.remaining} of {l.received} {l.unit} remaining / {when(l.receivedAt)}</p>)}
  </Panel>;
}
