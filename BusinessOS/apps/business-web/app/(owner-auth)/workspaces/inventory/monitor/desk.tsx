"use client";

import { WorkspaceHeader } from "../../navigation/workflows";
import { Panel, StatusBadge } from "@businessos/ui-web";

import { useNavigationGuard } from "../../navigation/context";

import Link from "next/link";
import {useCallback,useEffect,useRef,useState} from "react";
import {ApiError,BusinessOSApiClient} from "@businessos/api-client";
import type {MonitorLocations,MonitorPage,MonitorPosition,MonitorThreshold,MonitorInvestigation} from "@businessos/api-contracts";
import styles from "../../workspace.module.css";
import local from "./monitor.module.css";

const views={LOW:"Low stock",DRIFT:"Investigations",SETTINGS:"Reorder points"};
type View=keyof typeof views;
type Command={key:string;body:MonitorThreshold|MonitorInvestigation};
const reasons:Record<string,string>={
  MISSING_BALANCE:"Stock movements have no matching balance.",
  MISSING_JOURNAL:"A balance has no matching journal.",
  QUANTITY:"The balance differs from the movement total.",
  COMMITMENTS:"Held or allocated stock exceeds on-hand stock.",
  JOURNAL_CHAIN:"The movement sequence, version or unit does not match the balance.",
  QUARANTINE:"The damage or quarantine history needs review.",
  ONE_PIECE:"Total custody exceeds one unit for this item.",
  SKU_REVIEW:"This SKU needs review before use.",
  RECHECK_REQUIRED:"The last check matched. Recheck to release this position."
};
const status={OK:"Within limits",LOW:"Low stock",OPEN:"Quarantined",INVESTIGATING:"Under investigation"};
const time=(date:string)=>new Date(date).toLocaleString();
const stockLabel=(row:MonitorPosition)=>row.state==="OK"&&row.threshold===null?"No reorder point":status[row.state];

type Launch={branch:string;location:string;revision:number;view:View;variant:string|undefined};
export function MonitorDesk({initial}:{initial?:Launch}){
  const launch=useRef(initial);
  const [highlight,setHighlight]=useState<string>();
  const [owner,setOwner]=useState(false);
  const [locations,setLocations]=useState<MonitorLocations>(),[page,setPage]=useState<MonitorPage>();
  const [location,setLocation]=useState(""),[view,setView]=useState<View>("LOW");
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(true),[offline,setOffline]=useState(false),[stale,setStale]=useState(false);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[pending,setPending]=useState<Command>();
  const generation=useRef(0),running=useRef(false),identity=useRef(""),alert=useRef<HTMLParagraphElement>(null);
  const selected=useRef<{view:View;location:string}>({view:"LOW",location:""});
  const clear=useCallback(()=>{
    launch.current=undefined;setHighlight(undefined);
    identity.current="";selected.current={view:"LOW",location:""};
    setLocation("");setLocations(undefined);setView("LOW");setOwner(false);
    setDrafts({});setPage(undefined);setPending(undefined);setNotice("");
  },[]);
  const load=useCallback(async(command?:Command,cursor?:string)=>{
    if(running.current)return;
    running.current=true;
    const rev=generation.current;
    const live=()=>rev===generation.current;
    setBusy(true);setError("");setNotice("");
    try{
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,list]=await Promise.all([api.getOwnerSession(),api.listWorkspaces({})]);
      if(!live())return;
      if(session.state!=="ACTIVE"||!list.activeContext){clear();setError("Sign in and choose a workspace.");return;}
      const access={workspaceContextVersion:list.activeContext.contextVersion,csrfToken:session.csrfToken};
      const [workspace,options]=await Promise.all([api.getCurrentWorkspace(access),api.listMonitorLocations(access)]);
      if(!live())return;
      const scope=JSON.stringify([workspace.tenant.id,workspace.membership.id,workspace.contextVersion]);
      if(identity.current&&scope!==identity.current){clear();setError("Workspace changed. Refresh to continue.");return;}
      identity.current=scope;
      if(launch.current){
        const target=launch.current;
        if(target.revision!==access.workspaceContextVersion ||
            !options.items.some(l=>l.locationId===target.location && l.branchId===target.branch)){
          clear();setError("The workspace or location has changed. Refresh to review permitted locations.");return;
        }
        selected.current={location:target.location,view:target.view};
        setView(target.view);setHighlight(target.variant);launch.current=undefined;
      }
      const loc=selected.current.location?options.items.find(l=>l.locationId===selected.current.location):options.items[0];
      if(!loc){clear();setError("No permitted stock location. Check your branch access.");return;}
      const {locationId,branchId}=loc;
      selected.current.location=locationId;
      setOwner(workspace.membership.kind==="OWNER");
      setLocations(options);setLocation(locationId);
      if(command){
        if(command.body.locationId!==locationId||command.body.branchId!==branchId){clear();setError("Location changed. Reopen the monitor.");return;}
        const headers={...access,idempotencyKey:command.key};
        setPending(command);
        const receipt="threshold" in command.body?await api.setStockThreshold(command.body,headers):await api.investigateStock(command.body,headers);
        if(!live())return;
        setPending(undefined);
        setDrafts(previous=>{const next={...previous};delete next[receipt.variantId];return next;});
        setNotice("threshold" in command.body?receipt.threshold===null?"Reorder point cleared.":"Reorder point saved.":
          command.body.action==="ACKNOWLEDGE"?"Investigation started. Stock stays blocked.":
            receipt.reason?"Mismatch remains. Stock stays blocked.":"Recheck matched. Investigation closed.");
      }
      const result=await api.listStockMonitor({branchId,locationId,view:selected.current.view,cursor},access);
      if(!live())return;
      setPage(previous=>cursor&&previous?{...result,items:[...previous.items,...result.items]}:result);
      setStale(false);
    }catch(e){
      if(!live())return;
      const api=e instanceof ApiError?e:undefined;
      if(api&&([401,403,404].includes(api.status)||api.envelope.code==="VERSION_CONFLICT")){
        clear();setError(api.status===401?"Sign in again.":"Access changed or no location is available. Check with your Owner.");
      }else{
        if(api&&api.status<500)setPending(undefined);
        setStale(!api||api.status!==422);
        setError(api?.status===429?"Wait before refreshing stock.":api?.envelope.message??"Could not confirm stock. Check your connection.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{if(live()){running.current=false;setBusy(false);}}
  },[clear]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?undefined:new BroadcastChannel("businessos-workspace-context");
    const reset=()=>{generation.current++;running.current=false;clear();void load();};
    const network=()=>{setOffline(!navigator.onLine);if(navigator.onLine)void load();else setStale(true);};
    channel?.addEventListener("message",reset);
    window.addEventListener("offline",network);window.addEventListener("online",network);
    network();
    return ()=>{generation.current++;running.current=false;channel?.close();
      window.removeEventListener("offline",network);window.removeEventListener("online",network);};
  },[clear,load]);
  const loc=locations?.items.find(l=>l.locationId===location);
  const disabled=busy||offline||!!pending;
  const blocked=disabled||stale||!locations?.accepting;
  function choose(next:View,id:string){
    if(Object.keys(drafts).length&&!window.confirm("Discard unsaved reorder points?"))return;
    setHighlight(undefined);selected.current={view:next,location:id};setView(next);setLocation(id);setDrafts({});setPage(undefined);void load();
  }
  function act(row:MonitorPosition,action:"SET"|"CLEAR"|"ACKNOWLEDGE"|"RECHECK"){
    if(!loc||blocked)return;
    const {variantId,version:expectedVersion}=row;
    const base={variantId,expectedVersion,branchId:loc.branchId,locationId:loc.locationId};
    const key=crypto.randomUUID();
    if(action==="RECHECK"||action==="ACKNOWLEDGE"){
      if(action==="RECHECK"&&!window.confirm("Recheck "+row.sku+" and release this block only if stock matches?"))return;
      void load({key,body:{...base,action}});
      return;
    }
    const threshold=action==="CLEAR"?null:drafts[variantId]??row.threshold??"";
    if(threshold!==null&&(!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,8})?$/.test(threshold)||(threshold.split(".")[1]?.length??0)>row.scale)){
      setError("Enter zero or a positive quantity with up to "+row.scale+" decimal places for "+row.sku+".");
      document.getElementById(variantId)?.focus();return;
    }
    if(threshold===null&&!window.confirm("Clear the reorder point for "+row.sku+" at "+loc.label+"?"))return;
    void load({key,body:{...base,threshold}});
  }
  useNavigationGuard(() => (!pending && !Object.keys(drafts).length) || window.confirm("Leave with pending stock changes? Check the saved values when you return."));
  return <main className={styles.page}>
    <WorkspaceHeader title="Stock monitoring">
      <button disabled={busy||offline} onClick={()=>void load()}>Refresh stock</button>
    </WorkspaceHeader>
    <p id="monitor-error" role="alert" className={styles.notice} tabIndex={-1} ref={alert}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect to continue.":busy?"Checking stock...":
      pending?"Confirmation unavailable. Retry the same request.":stale?"Refresh before continuing.":notice}</p>
    {pending&&<button disabled={busy||offline} onClick={()=>void load(pending)}>Retry same request</button>}
    {locations&&loc&&<div className={local.desk}>
      <Panel className={styles.panel+" "+local.rail}>
        <label>Stock location<select aria-label="Stock location" value={location} disabled={disabled} onChange={e=>choose(view,e.target.value)}>
          {locations.items.map(l=><option key={l.locationId} value={l.locationId}>{l.label}</option>)}
        </select></label>
        <nav aria-label="Stock monitoring">{(Object.keys(views) as View[]).map(k=>
          <button key={k} aria-current={view===k?"page":undefined} data-variant={view===k?"primary":undefined}
            disabled={disabled} onClick={()=>choose(k,location)}>{views[k]}</button>)}</nav>
        <p className={local.hint}>{locations.completedAt?"Last full check "+time(locations.completedAt):"First full check pending."}</p>
        {locations.exhausted&&<p role="alert">Scheduled checks stopped after repeated failures. Contact operations.</p>}
        {!locations.accepting&&<p>Monitoring is paused. Results may be stale.</p>}
      </Panel>
      <Panel className={styles.panel} aria-busy={busy}>
        <h2>{views[view]}</h2>
        <p>{view==="SETTINGS"?"Flag stock when available quantity reaches or falls below the reorder point. Zero means out of stock.":
          view==="LOW"?"Items at or below their reorder point at the last check.":"Stock remains blocked until an authorized recheck matches the journal."}</p>
        {view==="SETTINGS"&&!loc.canEdit&&<p>{owner?<Link href="/account">Verify with a passkey to edit</Link>:"Only an authorized Owner can change reorder points."}</p>}
        {page&&!page.items.length&&!busy&&<p>{view==="LOW"?"No low-stock alerts for this location.":view==="DRIFT"?"No open discrepancies.":"No eligible items on this page."}</p>}
        {highlight&&page&&!busy&&!page.items.some(r=>r.variantId===highlight)&&
          <p role="status">{page.nextCursor?"Load more items to find the selected SKU.":"The selected SKU is not in this view."}</p>}
        {page?.items.map(row=>{
          const held=row.state==="OPEN"||row.state==="INVESTIGATING";
          return <article className={local.row} key={row.variantId}>
            {row.variantId===highlight&&<strong>Selected in inventory</strong>}
            <header><h3>{row.sku} / {row.unit}</h3><StatusBadge tone={held?"error":row.state==="LOW"?"warning":"neutral"}>{stockLabel(row)}</StatusBadge></header>
            <dl>{[["Available",row.available],["Reorder point",row.threshold],["On hand",row.onHand],["Reserved",row.reserved],["Allocated",row.allocated],
              ...(held?[["Journal total",row.journal]]:[])].map(([label,value])=><div key={label}><dt>{label}</dt>
                <dd>{value??(label==="Reorder point"?"Unset":"Unavailable")}</dd></div>)}</dl>
            <p className={local.hint}>Checked {time(row.checkedAt)}</p>
            {held&&<><p>{reasons[row.reason??""]??"Review this stock position."} Contact Inventory Operations before making corrections.</p>
              {view==="DRIFT"&&loc.canInvestigate&&<div className={styles.actions}>
                {row.state==="OPEN"&&<button disabled={blocked} data-variant="primary" onClick={()=>act(row,"ACKNOWLEDGE")}>Start investigation</button>}
                <button disabled={blocked} onClick={()=>act(row,"RECHECK")}>Recheck stock</button></div>}</>}
            {!held&&view==="SETTINGS"&&loc.canEdit&&<form className={local.edit} onSubmit={e=>{e.preventDefault();act(row,"SET");}}>
              <label>Reorder point for {row.sku}<input id={row.variantId} inputMode="decimal" aria-describedby="monitor-error" disabled={blocked}
                value={drafts[row.variantId]??row.threshold??""} onChange={e=>setDrafts({...drafts,[row.variantId]:e.target.value})}/></label>
              <button type="submit" disabled={blocked} data-variant="primary">Save point</button>
              {row.threshold!==null&&<button type="button" disabled={blocked} onClick={()=>act(row,"CLEAR")}>Clear point</button>}
            </form>}
          </article>;
        })}
        {page?.nextCursor&&<button disabled={disabled} onClick={()=>void load(undefined,page.nextCursor!)}>More items</button>}
      </Panel>
    </div>}
  </main>;
}
