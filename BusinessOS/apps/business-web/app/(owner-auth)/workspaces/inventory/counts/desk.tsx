"use client";

import { CountScanner } from "./count-scanner";
import { WorkspaceHeader } from "../../navigation/workflows";
import { DataTable, EmptyState, Facts, Panel, StatusBadge } from "@businessos/ui-web";

import { useNavigationGuard } from "../../navigation/context";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { CountDetail, CountOptions, CountLocation, CountSummaryPage, CreateCountInput,
  CountBlindDetail, CountOversightDetail, CountCancelInput, CountRecountInput } from "@businessos/api-contracts";
import styles from "../../workspace.module.css";
import local from "./counts.module.css";

type Access = { workspaceContextVersion:number; csrfToken:string };
type Context = { access:Access; owner:boolean; elevated:boolean; name:string };
type Intent = ({type:"start"; body:CreateCountInput} |
  {type:"save"; id:string; version:number; lineId:string; quantity:string; scanned?:boolean} |
  {type:"submit"; id:string; version:number} |
  {type:"approve"; id:string; version:number; tag:string} |
  {type:"recount"; id:string; version:number; reason:CountRecountInput["reason"]} |
  {type:"cancel"; id:string; version:number; reason:CountCancelInput["reason"]}) & {key:string};
const labels = {OPEN:"Counting",SECOND_COUNT:"Second count",IN_REVIEW:"Awaiting review",NEEDS_RECOUNT:"Recount needed",
  POSTED:"Posted",CANCELLED:"Cancelled"};
const api=()=>new BusinessOSApiClient(window.location.origin,()=>"");

async function workspace():Promise<Context|undefined>{
  const client=api();
  const [session,workspaces]=await Promise.all([client.getOwnerSession(),client.listWorkspaces({})]);
  if(session.state!=="ACTIVE" || !workspaces.activeContext) return;
  const access={workspaceContextVersion:workspaces.activeContext.contextVersion,csrfToken:session.csrfToken};
  const current=await client.getCurrentWorkspace(access);
  return {access,name:current.tenant.displayName,owner:current.membership.kind==="OWNER",elevated:session.assurance==="ELEVATED"};
}

async function send(intent:Intent,access:Access){
  const client=api(), options={...access,idempotencyKey:intent.key};
  if(intent.type==="start") return client.createStockCount(intent.body,options);
  const body={expectedVersion:intent.version};
  switch(intent.type) {
    case "save": return client.saveStockCountLine(intent.id,intent.lineId,{...body,quantity:intent.quantity},options);
    case "submit": return client.submitStockCount(intent.id,body,options);
    case "approve": return client.approveStockCount(intent.id,body,{...options,ifMatch:intent.tag});
    case "recount": return client.recountStockCount(intent.id,{...body,reason:intent.reason},options);
    case "cancel": return client.cancelStockCount(intent.id,{...body,reason:intent.reason},options);
  }
}

export function CountDesk({initialCount}:{initialCount?:string}){
  const [context,setContext]=useState<Context>();
  const [page,setPage]=useState<CountSummaryPage>();
  const [locations,setLocations]=useState<CountLocation[]>([]);
  const [detail,setDetail]=useState<CountDetail>();
  const [tag,setTag]=useState("");
  const [busy,setBusy]=useState(true),[stale,setStale]=useState(false),[offline,setOffline]=useState(false);
  const [notice,setNotice]=useState(""),[error,setError]=useState("");
  const [pending,setPending]=useState<Intent>();
  const [start,setStart]=useState(false);
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [scanning,setScanning]=useState(false);
  const scanActive=useRef(false);
  const scanBusy=useCallback((active:boolean)=>{
    scanActive.current=active;
    setScanning(active);
  },[]);
  const [focusLine,setFocusLine]=useState("");
  const currentId=useRef(initialCount),generation=useRef(0),running=useRef(false);
  const alert=useRef<HTMLParagraphElement>(null), heading=useRef<HTMLHeadingElement>(null);
  const read=useCallback(async (ctx?:Context,choice?:string,intent?:Intent,cursor?:string)=>{
    if(running.current || (scanActive.current && !(intent?.type==="save" && intent.scanned)))return;
    running.current=true;
    const revision=generation.current;
    const active=()=>generation.current===revision;
    setBusy(true);setError("");
    let confirmed=false;
    try{
      const scope=ctx??await workspace();
      if(!active())return;
      if(!scope){setError("Sign in and select a workspace to open stock counts.");return;}
      setContext(scope);
      const client=api();
      if(intent){
        setPending(intent);
        const receipt=await send(intent,scope.access);
        if(!active())return;
        confirmed=true;
        setPending(undefined);
        currentId.current=receipt.countId;
        setStart(false);
        setNotice(intent.type==="save"?"Quantity saved.":intent.type==="approve"?"Count posted.":labels[receipt.state]+".");
        if(intent.type==="save")setDrafts(previous=>{const next={...previous};delete next[intent.lineId];return next;});
        if(intent.type==="recount")setDrafts({});
      }
      if(choice)currentId.current=choice;
      const listing=await client.listStockCounts({cursor},scope.access);
      if(!active())return;
      setPage(listing);
      if(!ctx && scope.owner && scope.elevated){
        const options=await client.getCountOptions({},scope.access);
        if(!active())return;
        setLocations(options.locations);
      }
      if(currentId.current){
        let etag="";
        const detailClient=new BusinessOSApiClient(window.location.origin,()=>"",async(url,options)=>{
          const result=await fetch(url,options);
          etag=result.headers.get("ETag")??"";
          return result;
        });
        const result=await detailClient.getStockCount(currentId.current,scope.access);
        if(!active())return;
        setDetail(result);setTag(etag);
        if(choice||intent && intent.type!=="save")requestAnimationFrame(()=>heading.current?.focus());
        if(intent?.type==="save" && "lines" in result) {
          if(intent.scanned){
            setStale(false);
            return result;
          }
          const next=result.lines.find(line=>line.quantity===null);
          setFocusLine(next?.id??"submit-count");
        }
      }
      setStale(false);
    }catch(failure){
      if(!active())return;
      const apiError=failure instanceof ApiError?failure:undefined;
      if(apiError && ([401,403,404].includes(apiError.status)||apiError.envelope.code==="VERSION_CONFLICT")){
        setPending(undefined);setDetail(undefined);setPage(undefined);setDrafts({});setLocations([]);setTag("");setStart(false);
        setNotice("");currentId.current=undefined;
        setError("Access or workspace changed. Reopen stock counts.");
      }else{
        if(apiError && apiError.status<500)setPending(undefined);
        setStale(confirmed||!apiError||apiError.status>=409&&apiError.status!==422);
        setError(apiError?.envelope.message??"Could not confirm the latest count. Check your connection.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(active()){running.current=false;setBusy(false);}
    }
  },[]);
  useEffect(()=>{
    const load=()=>{
      generation.current++; running.current=false; currentId.current=undefined;
      setContext(undefined);setPage(undefined);setLocations([]);setDetail(undefined);setNotice("");setError("");
      setDrafts({});setTag("");setPending(undefined);setStart(false);void read();
    };
    const channel=typeof BroadcastChannel==="undefined"?undefined:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",load);
    void read();
    return ()=>{generation.current++;running.current=false;channel?.close();};
  },[read]);
  useEffect(()=>{
    const update=()=>{
      setOffline(!navigator.onLine);
      if(!navigator.onLine)setStale(true);
      else if(context)void read(context);
    };
    const refresh=()=>{if(context && navigator.onLine)void read(context);};
    setOffline(!navigator.onLine);
    window.addEventListener("online",update);window.addEventListener("offline",update);window.addEventListener("focus",refresh);
    return ()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);window.removeEventListener("focus",refresh);};
  },[context,read]);
  useEffect(()=>{
    if(focusLine&&!busy){
      const field=document.getElementById(focusLine);
      field?.focus();setFocusLine("");
    }
  },[busy,focusLine]);
  useEffect(()=>{
    if(!Object.keys(drafts).length)return;
    const prevent=(event:BeforeUnloadEvent)=>event.preventDefault();
    window.addEventListener("beforeunload",prevent);
    return()=>window.removeEventListener("beforeunload",prevent);
  },[drafts]);

  useNavigationGuard(() => !Object.keys(drafts).length || window.confirm("Discard unsaved count entries?"));
  const blocked=busy||offline||stale||!!pending||scanning;
  const change=(intent:Intent)=>void read(context,undefined,intent);
  const choose=(id:string)=>{
    if(!Object.keys(drafts).length || window.confirm("Leave this count and discard unsaved entries?")){
      setDrafts({});setNotice("");void read(context,id);
    }
  };
  return <main className={styles.page} aria-labelledby="count-title">
    <WorkspaceHeader title="Stock counts" titleId="count-title">
      <button disabled={busy||offline||scanning} onClick={()=>void read(context)}>Refresh counts</button>
      {context?.owner&&context.elevated&&locations.length>0&&<button disabled={blocked} type="button" data-variant="primary"
            onClick={()=>setStart(v=>!v)}>{start?"Close start form":"Start a count"}</button>}
    </WorkspaceHeader>
    <p role="alert" tabIndex={-1} ref={alert} className={styles.notice}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect before saving.":busy?"Updating counts...":
      pending?"Delivery uncertain. Retry the same request.":stale?"Refresh to confirm the latest count.":notice}</p>
    {pending&&<button disabled={busy||offline||scanning} onClick={()=>change(pending)}>Retry same request</button>}
    <div className={styles.grid}>
      <Panel className={styles.panel} aria-labelledby="count-list">
        <h2 id="count-list">Counts</h2>
        {page?.items.length===0&&<EmptyState title="No counts are available to you.">
          <p>{context?.owner&&locations.length ? "Choose a location and assign a counter to begin." : "Assigned counts will appear here."}</p>
        </EmptyState>}
        {!!page?.items.length&&<DataTable label="Stock counts" rows={page.items} rowKey={item=>item.id} columns={[
          {name:"Location",render:item=><>{item.branchLabel} / {item.locationLabel}<p>{item.mode==="FULL"?"Full count":"Cycle count"}</p></>},
          {name:"Progress",render:item=><>{item.completed} of {item.total} saved</>},
          {name:"Status",render:item=><StatusBadge tone={item.state==="POSTED"?"success":item.state==="NEEDS_RECOUNT"?"warning":"neutral"}>
            {labels[item.state]}</StatusBadge>},
          {name:"Details",numeric:true,render:item=><button aria-pressed={item.id===detail?.id} data-variant="ghost"
            disabled={busy||offline||!!pending||scanning} onClick={()=>choose(item.id)}>Open count</button>},
        ]}/>}
        {page?.nextCursor&&<button disabled={blocked} onClick={()=>void read(context,undefined,undefined,page.nextCursor!)}>More counts</button>}
      </Panel>
      <div className={styles.details}>
        {!start&&!detail&&context?.owner&&locations.length>0&&<Panel aria-label="Count planning">
          <h2>Plan a count</h2>
          <p>Count all eligible items at one location or choose specific SKUs for a cycle count.</p>
          <Facts items={locations.map(l=>[l.branchLabel+" / "+l.locationLabel,l.secondCount?"Second count required":"Single count"])} />
          <p>Counters enter quantities without seeing expected balances. Review differences before posting corrections.</p>
        </Panel>}
        {start&&context&&<StartCount locations={locations} context={context} disabled={blocked} onStart={body=>change({
          type:"start",body,key:crypto.randomUUID()
        })}/>}
        {detail&&<Panel className={styles.panel} aria-labelledby="count-detail">
          <h2 tabIndex={-1} ref={heading} id="count-detail">{labels[detail.state]}</h2>
          <p>{detail.branchLabel} / {detail.locationLabel} / Round {detail.round} / {detail.completed} of {detail.total} saved</p>
          {!detail.accepting&&!["POSTED","CANCELLED"].includes(detail.state)&&<p>Stock counts are paused. Contact the workspace owner.</p>}
          {"lines" in detail && context && (detail.view==="COUNTER"?detail.state==="OPEN":detail.state==="SECOND_COUNT") &&
            <CountScanner key={[detail.id,detail.round,detail.view,context.access.workspaceContextVersion].join(":")}
              detail={detail} workspaceContextVersion={context.access.workspaceContextVersion}
              disabled={offline||stale||!detail.accepting||(!scanning&&(busy||!!pending))}
              unsaved={detail.lines.some(l=>drafts[l.id]!==undefined)} onBusy={scanBusy}
              onSave={(lineId,quantity,version,key)=>read(context,undefined,{
                type:"save",scanned:true,id:detail.id,lineId,quantity,version,key,
              })} onRefresh={()=>void read(context)}/>}
          {"lines" in detail?<BlindCount detail={detail} drafts={drafts} disabled={blocked||!detail.accepting}
            onEdit={(id,value)=>setDrafts(d=>({...d,[id]:value}))} onCommand={change}/>:
            <ReviewCount detail={detail} disabled={blocked} tag={tag} onCommand={change}/>}
        </Panel>}
      </div>
    </div>
  </main>;
}

function StartCount({locations,context,disabled,onStart}:{locations:CountLocation[]; context:Context; disabled:boolean;onStart:(body:CreateCountInput)=>void}){
  const [chosen,setChosen]=useState("");
  const location=locations.find(item=>item.locationId===chosen);
  const [options,setOptions]=useState<CountOptions>();
  const [loading,setLoading]=useState(false),[error,setError]=useState("");
  const [mode,setMode]=useState<"FULL"|"CYCLE">("CYCLE"),[counter,setCounter]=useState(""),[verifier,setVerifier]=useState("");
  const [variants,setVariants]=useState<string[]>([]);
  const sequence=useRef(0);
  async function get(part:CountLocation,cursor?:string){
    const id=++sequence.current;
    setLoading(true);setError("");
    try{
      const next=await api().getCountOptions({branchId:part.branchId,locationId:part.locationId,cursor},context.access);
      if(id===sequence.current)setOptions(old=>cursor&&old?{...next,items:[...old.items,...next.items]}:next);
    }catch{
      if(id===sequence.current)setError("Could not load items and counters for this location.");
    }finally{
      if(id===sequence.current)setLoading(false);
    }
  }
  return <Panel className={styles.panel} aria-labelledby="start-count">
    <h2 id="start-count">Start a count</h2>
    <form className={styles.form} onSubmit={e=>{
      e.preventDefault();if(!location||!options||disabled||loading)return;
      onStart({branchId:location.branchId,locationId:location.locationId,policyVersion:location.policyVersion,mode,
        counterMembershipId:counter,...location.secondCount?{verifierMembershipId:verifier}:{},...mode==="CYCLE"?{variantIds:variants}:{}});
    }}>
      <label>Stock location<select required value={chosen} disabled={disabled} onChange={e=>{
        const value=e.target.value;setChosen(value);setOptions(undefined);setCounter("");setVerifier("");setVariants([]);
        const part=locations.find(l=>l.locationId===value);if(part)void get(part);
      }}>
        <option value="" disabled>Choose a location</option>
        {locations.map(l=><option key={l.locationId} value={l.locationId}>{l.branchLabel} / {l.locationLabel}</option>)}
      </select></label>
      {loading&&<p role="status">Loading items and counters...</p>}
      {error&&location&&<><p role="alert">{error}</p><button type="button" disabled={disabled||loading} onClick={()=>void get(location)}>Retry location</button></>}
      {options&&location&&<>
        <label>Count type<select value={mode} disabled={disabled} onChange={e=>setMode(e.target.value as "FULL"|"CYCLE")}>
          <option value="CYCLE">Cycle count / selected items</option><option value="FULL">Full count / all items at this location</option></select></label>
        <label>Counter<select required value={counter} disabled={disabled} onChange={e=>{setCounter(e.target.value);if(e.target.value===verifier)setVerifier("");}}>
          <option value="" disabled>Choose a counter</option>
          {options.counters.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
        </select></label>
        {location.secondCount&&<label>Second counter<select required value={verifier} disabled={disabled} onChange={e=>setVerifier(e.target.value)}>
          <option value="" disabled>Choose a different counter</option>
          {options.counters.filter(c=>c.id!==counter).map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
        </select></label>}
        {mode==="CYCLE"&&<fieldset className={local.items}><legend>Items to count</legend>
          {options.items.length===0&&<p>No eligible items at this location.</p>}
          {options.items.map(item=><label key={item.variantId}><input type="checkbox" checked={variants.includes(item.variantId)}
            disabled={disabled||variants.length>=location.maxLines&&!variants.includes(item.variantId)} onChange={e=>{const checked=e.target.checked;setVariants(current=>
              checked?[...current,item.variantId]:current.filter(id=>id!==item.variantId));}}/>{item.sku} ({item.unit})</label>)}
          {options.nextCursor&&<button disabled={disabled||loading} type="button"
            onClick={()=>void get(location,options.nextCursor!)}>More items</button>}
        </fieldset>}
        <p>The counter records physical quantities. A supervisor reviews the result before stock changes.</p>
        <button data-variant="primary" disabled={disabled||loading||!counter||location.secondCount&&!verifier||
          mode==="CYCLE"&&!variants.length}>Assign count</button>
      </>}
    </form>
  </Panel>;
}

function BlindCount({detail,drafts,disabled,onEdit,onCommand}:{detail:CountBlindDetail;drafts:Record<string,string>;disabled:boolean;
  onEdit:(id:string,value:string)=>void;onCommand:(intent:Intent)=>void}){
  const editable=detail.view==="COUNTER"?detail.state==="OPEN":detail.state==="SECOND_COUNT";
  const unsaved=detail.lines.some(l=>drafts[l.id]!==undefined);
  const action={id:detail.id,version:detail.version};
  return <>
    <p>Count this item's on-hand units at the selected location. Leave segregated quarantine out. Save 0 if none are present.</p>
    <ul className={local.tally}>{detail.lines.map(line=><li key={line.id}>
      {editable?<form className={local.entry} onSubmit={e=>{
        e.preventDefault();if(disabled)return;
        onCommand({...action,type:"save",lineId:line.id,quantity:drafts[line.id]??line.quantity??"",key:crypto.randomUUID()});
      }}>
        <label htmlFor={line.id}>{line.sku} ({line.unit})</label>
        <input id={line.id} required autoComplete="off" inputMode="decimal" maxLength={25} disabled={disabled}
          value={drafts[line.id]??line.quantity??""} onChange={e=>onEdit(line.id,e.target.value)}/>
        <button disabled={disabled} aria-label={"Save "+line.sku}>Save</button>
        <small>{drafts[line.id]!==undefined?"Unsaved":line.savedAt?"Saved":"Uncounted"}</small>
      </form>:<p>{line.sku} / {line.quantity===null?"Uncounted":line.quantity+" "+line.unit}</p>}
    </li>)}</ul>
    {editable&&<button id="submit-count" data-variant="primary" disabled={disabled||unsaved||detail.completed!==detail.total}
      onClick={()=>{if(window.confirm("Submit the saved quantities for this round?"))onCommand({...action,type:"submit",key:crypto.randomUUID()});}}>
      Submit count</button>}
    {editable&&unsaved&&<p>Save each changed quantity before submitting.</p>}
  </>;
}

function ReviewCount({detail,disabled,tag,onCommand}:{detail:CountOversightDetail;disabled:boolean;tag:string;onCommand:(intent:Intent)=>void}){
  const [reason,setReason]=useState<CountRecountInput["reason"]>("STOCK_CHANGED");
  const review=detail.review, terminal=detail.state==="POSTED"||detail.state==="CANCELLED";
  const action={id:detail.id,version:detail.version};
  const changed=review?.rows.some(r=>r.changed);
  const commitment=review?.rows.some(r=>r.commitmentBlocked);
  const piece=review?.rows.some(r=>r.pieceBlocked);
  return <>
    {review&&<>
      <p>Checked {new Date(detail.checkedAt).toLocaleTimeString()}</p>
      {detail.state==="NEEDS_RECOUNT"&&<p>The two tallies differ. Request another blind count.</p>}
      {review.rosterChanged&&<p>The stock roster changed. Request a fresh count.</p>}
      {changed&&!review.rosterChanged&&<p>Stock moved during this round. Request a fresh count.</p>}
      {(review.assignmentChanged||review.policyChanged)&&<p>The staffing or count settings changed. Ask the owner to review this count.</p>}
      {commitment&&<p>Resolve existing commitments or pending damage before posting.</p>}
      {piece&&<p>A piece is already recorded elsewhere. Review the location and quarantine history.</p>}
      {!review.canApprove&&<p>Your approval limit or stock unit does not cover these differences.</p>}
      <ul className={local.tally}>{review.rows.map(line=><li key={line.id} className={local.comparison}>
        <strong>{line.sku} ({line.unit})</strong>
        <dl>{[["Expected",line.expected],["Counted",line.quantity],...line.verified!==null?[["Second count",line.verified]]:[],
          ["Variance",line.variance],["On hand",line.onHand],["Held",line.held],["Allocated",line.allocated],["Available",line.available]]
          .map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value??"Unavailable"}</dd></div>)}</dl>
      </li>)}</ul>
      {detail.state==="IN_REVIEW"&&<button data-variant="primary" disabled={disabled||!detail.accepting||!tag||!review.canApprove||
        changed||commitment||piece||review.rosterChanged||review.assignmentChanged||review.policyChanged}
        onClick={()=>{if(window.confirm("Approve and post "+review.rows.filter(r=>r.variance!=="0").length+
          " stock differences at "+detail.locationLabel+"?"))onCommand({...action,type:"approve",tag,key:crypto.randomUUID()});}}>
        Approve and post</button>}
      <form className={styles.form} onSubmit={e=>{
        e.preventDefault();
        if(!disabled&&detail.accepting&&window.confirm("Start a fresh round and retain the previous count?"))
          onCommand({...action,type:"recount",reason,key:crypto.randomUUID()});
      }}>
        <label>Reason for recount<select value={reason} disabled={disabled} onChange={e=>setReason(e.target.value as CountRecountInput["reason"])}>
          <option value="STOCK_CHANGED">Stock moved</option><option value="ROSTER_CHANGED">Items changed</option>
          <option value="TALLY_MISMATCH">Tallies differ</option><option value="COUNT_ERROR">Counting error</option></select></label>
        <button disabled={disabled||!detail.accepting||review.assignmentChanged}>Request recount</button>
      </form>
    </>}
    {detail.state==="POSTED"&&<>
      <p>{detail.movements?.length?"Stock journal corrections recorded.":"The count matched stock. No corrections were needed."}</p>
      <ul className={styles.list}>{detail.movements?.map(m=><li key={m.id}><span>{m.sku} / {m.variance} {m.unit}</span>{detail.view==="OWNER"?<Link href={"/workspaces/inventory?"+new URLSearchParams({
        branch:detail.branchId,location:detail.locationId,variant:m.variantId,reference:m.reference
      }).toString()}>View stock movement</Link>:<small>{m.reference}</small>}</li>)}</ul>
      {detail.view==="OWNER"&&<Link href="/workspaces/inventory">Open inventory journal</Link>}
    </>}
    {detail.view==="OWNER"&&!terminal&&<button disabled={disabled} onClick={()=>{
      if(window.confirm("Cancel this count? Saved observations will remain in history."))
        onCommand({...action,type:"cancel",reason:"COUNT_CANCELLED",key:crypto.randomUUID()});
    }}>Cancel count</button>}
  </>;
}
