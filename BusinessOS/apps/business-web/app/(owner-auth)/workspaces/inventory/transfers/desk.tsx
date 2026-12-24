"use client";
import { Icon } from "../../navigation/icons";

import { useNavigationGuard } from "../../navigation/context";
import { WorkspaceHeader } from "../../navigation/workflows";
import { DataTable, EmptyState, Panel, StatusBadge, Toolbar } from "@businessos/ui-web";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { TransferArrival,TransferMissing,TransferDetail,TransferPage,TransferOptions,TransferHistory,TransferStock,TransferReceipt,TransferSummary } from "@businessos/api-contracts";
import styles from "../../workspace.module.css";
import local from "./transfers.module.css";
import { TransferBarcode } from "./transfer-barcode";

type Access={workspaceContextVersion:number;csrfToken:string};
type Write=(client:BusinessOSApiClient,access:Access)=>Promise<TransferReceipt>;
const labels={REQUESTED:"Awaiting approval",APPROVED:"Ready to pick",PICKED:"Ready to dispatch",IN_TRANSIT:"In transit",
  EXCEPTION:"Needs review",RECEIVED:"Received",CANCELLED:"Cancelled"};
const actionLabels={REQUEST:"Request",APPROVE:"Approve transfer",PICK:"Confirm pick",DISPATCH:"Dispatch stock",
  CANCEL:"Cancel transfer",RECEIVE:"Record receipt",EXCEPTION:"Report missing stock",RESOLVE:"Resolve discrepancy"};
const time=(value:string)=>new Date(value).toLocaleString();
const positive=(s:string)=>/[1-9]/.test(s);
const valid=(s:string,scale:number)=>/^(0|[1-9]\d{0,15})(\.\d{1,8})?$/.test(s)&&(s.split(".")[1]?.length??0)<=scale;
const whole=(s:string)=>BigInt(s.split(".")[0]!+(s.split(".")[1]??"").padEnd(8,"0"));
function Snapshot({stock}:{stock:TransferStock}){
  if(stock.status==="MISMATCH") return <p>Stock needs review. Contact the Owner.</p>;
  return <dl>{[["On hand",stock.onHand],["Reserved",stock.reserved],["Allocated",stock.allocated],["Available",stock.available]].map(([key,v])=>
    <div key={key}><dt>{key}</dt><dd>{v}</dd></div>)}</dl>;
}

export function TransferDesk({initialId}:{initialId?:string}){
  const [page,setPage]=useState<TransferPage>(),[opts,setOpts]=useState<TransferOptions>();
  const [detail,setDetail]=useState<TransferDetail>(),[history,setHistory]=useState<TransferHistory>();
  const [contextVersion,setContextVersion]=useState<number>();
  const [tag,setTag]=useState(""),[routeId,setRoute]=useState("");
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(true),[offline,setOffline]=useState(false),[stale,setStale]=useState(false);
  const [error,setError]=useState(""),[notice,setNotice]=useState("");
  const [pending,setPending]=useState<Write>();
  const [filter,setFilter]=useState<TransferSummary["state"]>();
  const current=useRef(initialId),routeRef=useRef(""),scope=useRef(""),generation=useRef(0),lock=useRef(false);
  const filterRef=useRef<TransferSummary["state"]|undefined>(undefined);
  const heading=useRef<HTMLHeadingElement>(null),alert=useRef<HTMLParagraphElement>(null);
  const clear=useCallback(()=>{
    setContextVersion(undefined);scope.current="";current.current=undefined;routeRef.current="";setRoute("");setPage(undefined);setDetail(undefined);
    setHistory(undefined);setDraft({});setPending(undefined);setOpts(undefined);setTag("");setNotice("");
  },[]);
  const load=useCallback(async(write?:Write,cursor?:string,older?:string,more?:string)=>{
    if(lock.current)return;
    lock.current=true;
    const rev=generation.current;
    const live=()=>rev===generation.current;
    setBusy(true);setError("");setNotice("");
    let confirmed=false;
    try{
      const client=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,list]=await Promise.all([client.getOwnerSession(),client.listWorkspaces({})]);
      if(!live())return;
      if(session.state!=="ACTIVE"||!list.activeContext){clear();setError("Sign in and choose a workspace.");return;}
      const access={workspaceContextVersion:list.activeContext.contextVersion,csrfToken:session.csrfToken};
      const workspace=await client.getCurrentWorkspace(access);
      if(!live())return;
      const identity=JSON.stringify([workspace.tenant.id,workspace.membership.id,access.workspaceContextVersion]);
      if(scope.current&&scope.current!==identity){clear();setError("Workspace changed. Refresh to continue.");return;}
      scope.current=identity;

      if(write){
        setPending(()=>write);
        const receipt=await write(client,access);
        if(!live())return;
        confirmed=true;current.current=receipt.transferId;routeRef.current="";setRoute("");setPending(undefined);
        setNotice("Saved. "+labels[receipt.state]+".");setDraft({});setDetail(undefined);setHistory(undefined);
      }
      const [options,listing]=await Promise.all([client.getTransferOptions({routeId:routeRef.current||undefined,cursor:more},access),
        client.listStockTransfers({cursor,state:filterRef.current},access)]);
      if(!live())return;
      setOpts(prev=>more&&prev?{...options,items:[...prev.items,...options.items]}:options);
      setPage(listing);
      if(current.current){
        const transfer=current.current;
        let etag="";
        const reader=new BusinessOSApiClient(window.location.origin,()=>"",async(url,init)=>{
          const res=await fetch(url,init);etag=res.headers.get("ETag")??"";return res;
        });
        const [record,facts]=await Promise.all([reader.getStockTransfer(transfer,access),client.getTransferHistory(transfer,{cursor:older},access)]);
        if(!live())return;
        setDetail(record);setTag(etag);setContextVersion(access.workspaceContextVersion);
        if(confirmed&&record.partial)setNotice("Receipt saved. "+record.lines.filter(l=>positive(l.outstanding))
          .map(l=>l.sku+" has "+l.outstanding+" "+l.unit+" outstanding.").join(" "));
        setHistory(prev=>older&&prev?{...facts,items:[...prev.items,...facts.items]}:facts);
        if(write)requestAnimationFrame(()=>heading.current?.focus());
      }
      setStale(false);
    }catch(e){
      if(!live())return;
      const api=e instanceof ApiError?e:undefined;
      if(api&&([401,403,404].includes(api.status)||api.envelope.code==="VERSION_CONFLICT")){
        clear();setError(api.status===401?"Sign in again.":"No eligible transfer route or access changed. Check both branches with your Owner.");
      }else{
        if(api&&api.status<500)setPending(undefined);
        setStale(confirmed||!api||api.status>=409&&api.status!==422);
        setError(api?.status===429?"Too many requests. Wait and refresh.":api?.envelope.message??"Could not confirm the latest transfer. Check your connection.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{if(live()){lock.current=false;setBusy(false);}}
  },[clear]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?undefined:new BroadcastChannel("businessos-workspace-context");
    const reset=()=>{generation.current++;lock.current=false;clear();void load();};
    const online=()=>{setOffline(!navigator.onLine);if(navigator.onLine)void load();else setStale(true);};
    channel?.addEventListener("message",reset);
    window.addEventListener("online",online);window.addEventListener("offline",online);window.addEventListener("focus",online);
    online();
    return ()=>{generation.current++;lock.current=false;channel?.close();
      window.removeEventListener("online",online);window.removeEventListener("offline",online);window.removeEventListener("focus",online);};
  },[load,clear]);
  const disabled=busy||offline||!!pending,blocked=disabled||stale;
  const routes=opts?.routes.filter(r=>r.allowedActions.includes("REQUEST"))??[];
  const route=routes.find(r=>r.id===routeId);
  const choose=(key?:string,route="")=>{
    current.current=key;routeRef.current=route;setRoute(route);setDetail(undefined);setHistory(undefined);setDraft({});setNotice("");
    void load();requestAnimationFrame(()=>heading.current?.focus());
  };
  const confirm=(label:string,command:Write)=>{
    if(!blocked&&window.confirm(label+"?"))void load(command);
  };
  const warn=(message:string,key:string)=>{
    setError(message);document.getElementById(key)?.focus();
  };
  const input=(key:string,label:string)=><label>{label}<input disabled={disabled} inputMode="decimal" id={key}
    value={draft[key]??""} onChange={e=>setDraft({...draft,[key]:e.target.value})} aria-describedby="feedback"/></label>;
  const submit=()=>{
    if(!route||!opts)return;
    const lines=[];
    for(const item of opts.items){
      const quantity=draft[item.variantId];
      if(!quantity)continue;
      if(!valid(quantity,item.scale)||!positive(quantity)||!item.source.available||whole(quantity)>whole(item.source.available))
        return warn("Enter a positive quantity within available stock for "+item.sku+".",item.variantId);
      lines.push({variantId:item.variantId,quantity});
    }
    if(!lines.length||lines.length>route.maxLines)return warn("Choose between 1 and "+route.maxLines+" items.",opts.items[0]?.variantId??"feedback");
    const body={routeId,policyVersion:route.policyVersion,lines},idempotencyKey=crypto.randomUUID();
    confirm("Request "+lines.length+" items from "+route.sourceLabel+" to "+route.destinationLabel,
      (client,access)=>client.requestStockTransfer(body,{...access,idempotencyKey}));
  };
  const change=(action:TransferSummary["allowedActions"][number])=>{
    if(!detail)return;
    const {id,version:expectedVersion}=detail;
    const body={expectedVersion},options={idempotencyKey:crypto.randomUUID(),ifMatch:tag};
    const title=actionLabels[action]+" from "+detail.sourceLabel+" to "+detail.destinationLabel;
    if(action==="RECEIVE"){
      const deliveryRef=draft.reference??"";
      if(!/^[A-Za-z0-9-]{1,48}$/.test(deliveryRef))return warn("Enter a delivery reference using letters, digits or hyphens.","reference");
      const lines:TransferArrival[]=[];let partial=false,damage=false;
      for(const l of detail.lines){
        const accepted=draft[l.lineId]||"0",damaged=draft["d"+l.lineId]||"0";
        if(!valid(accepted,l.scale)||!valid(damaged,l.scale)||whole(accepted)+whole(damaged)>whole(l.outstanding))
          return warn("Check accepted and damaged amounts for "+l.sku+".",l.lineId);
        if(whole(accepted)+whole(damaged)<whole(l.outstanding))partial=true;
        if(positive(damaged))damage=true;
        if(positive(accepted)||positive(damaged))lines.push({lineId:l.lineId,accepted,damaged});
      }
      if(!lines.length)return warn("Enter what arrived.","reference");
      confirm(title+(damage?" and segregate damaged goods":partial?" as a partial delivery":" in full"),(client,access)=>
        client.receiveStockTransfer(id,{expectedVersion,deliveryRef,lines,reason:damage?"DAMAGED":partial?"PARTIAL_DELIVERY":"COMPLETE"},{...access,...options}));
    }else if(action==="EXCEPTION"){
      const lines:TransferMissing[]=[];
      for(const l of detail.lines){
        const quantity=draft["m"+l.lineId];
        if(!quantity||l.missing)continue;
        if(!valid(quantity,l.scale)||!positive(quantity)||whole(quantity)>whole(l.outstanding))return warn("Check missing amount.","m"+l.lineId);
        lines.push({lineId:l.lineId,quantity});
      }
      if(!lines.length)return warn("Enter the missing quantity.","feedback");
      confirm(title,(c,a)=>c.exceptionStockTransfer(id,{...body,lines,reason:"MISSING"},{...a,idempotencyKey:options.idempotencyKey}));
    }else if(action==="CANCEL"){
      const picked=detail.state==="PICKED";
      confirm(picked?"Confirm all goods are back on the shelf and cancel":title,(c,a)=>c.cancelStockTransfer(id,
        {...body,returnedToShelf:picked,reason:picked?"PICK_ERROR":detail.allowedActions.includes("APPROVE")?"DECLINED":"REQUEST_WITHDRAWN"},
        {...a,idempotencyKey:options.idempotencyKey}));
    }else if(action==="RESOLVE"){
      const damage=detail.lines.some(l=>positive(l.damaged));
      confirm(damage?"Confirm damaged goods remain segregated and close":"Confirm missing goods were recovered and close",
        (c,a)=>c.resolveStockTransfer(id,{...body,reason:damage?"DAMAGE_SEGREGATED":"MISSING_RECOVERED"},{...a,...options}));
    }else if(action!=="REQUEST"){
      const method=action==="PICK"?"pickStockTransfer":action==="APPROVE"?"approveStockTransfer":"dispatchStockTransfer";
      confirm(title,(c,a)=>c[method](id,body,{...a,...options}));
    }
  };
  const receive=detail?.allowedActions.includes("RECEIVE");
  const leg=receive?"RECEIVE":detail?.allowedActions.includes("PICK")?"PICK":undefined;
  const missing=detail?.allowedActions.includes("EXCEPTION");
  useNavigationGuard(() => (!pending && !Object.values(draft).some(Boolean)) ||
    window.confirm("Leave this transfer? Check pending requests before entering quantities again."));
  return <main className={styles.page}>
    <WorkspaceHeader title="Stock in transit">
      <button disabled={busy||offline} onClick={()=>void load()}>Refresh transfers</button>
      {routes.length>0&&<button disabled={blocked} data-variant="primary" onClick={()=>choose(undefined,routes[0]!.id)}><Icon name="plus" size={18}/>New transfer</button>}
    </WorkspaceHeader>
    <p id="feedback" className={styles.notice} role="alert" ref={alert} tabIndex={-1}>{error}</p>
    <p className={styles.notice} role="status">{offline?"Offline. Reconnect to continue.":busy?"Checking stock...":
      pending?"Delivery uncertain. Retry the same request.":stale?"Refresh and review current quantities.":notice}</p>
    {pending&&<button disabled={offline||busy} onClick={()=>void load(pending)}>Retry same request</button>}
    <div className={styles.grid}>
      <Panel className={styles.panel}>
        <Toolbar><h2>Transfers</h2>

          <label>Status <select disabled={disabled} value={filter??""} onChange={e=>{
            filterRef.current=(e.target.value||undefined) as typeof filter;setFilter(filterRef.current);void load();
          }}><option value="">All statuses</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        </Toolbar>
        {page&&<p className={local.meta}>Checked {time(page.checkedAt)}</p>}
        {page?.items.length===0&&<EmptyState title="No transfers in this view.">
          <p>{filter?"Choose another status to see more transfers.":routes.length?"Request stock on an available route to begin.":"Transfers assigned to you will appear here."}</p>
        </EmptyState>}
        {!!page?.items.length&&<DataTable label="Stock transfers" rowKey={t=>t.id}
          rows={page.items.slice().sort((a,b)=>Number(b.state==="EXCEPTION")-Number(a.state==="EXCEPTION"))}
          columns={[
            {name:"Route",render:t=><>{t.sourceLabel} to {t.destinationLabel}
              <p className={local.meta}>{t.lineCount} SKU{t.lineCount===1?"":"s"} / {t.dispatchedAt?"Dispatched "+time(t.dispatchedAt):time(t.updatedAt)}</p></>},
            {name:"Status",render:t=><StatusBadge tone={t.state==="EXCEPTION"?"warning":t.state==="RECEIVED"?"success":"neutral"}>
              {labels[t.state]}{t.partial?" / Part received":""}</StatusBadge>},
            {name:"Details",numeric:true,render:t=><button disabled={disabled} data-variant="ghost" aria-pressed={detail?.id===t.id}
              onClick={()=>choose(t.id)}>Open transfer</button>},
          ]}/>}
        {page?.nextCursor&&<button disabled={disabled} onClick={()=>void load(undefined,page.nextCursor!)}>More transfers</button>}
      </Panel>
      <Panel className={styles.panel}>
        <h2 tabIndex={-1} ref={heading}>{route?"Request stock":detail?labels[detail.state]:"Transfer details"}</h2>
        {!route&&!detail&&!busy&&<>
          <p>Open a transfer to check its progress and next step.</p>
          {!!routes.length&&<><h3>Available routes</h3>
            <ul className={styles.list}>{routes.map(r=><li key={r.id}>
              <strong>{r.sourceLabel} to {r.destinationLabel}</strong>
              <button data-variant="ghost" disabled={blocked} onClick={()=>choose(undefined,r.id)}>Use route</button>
            </li>)}</ul>
            <p>Stock is set aside when picked. Confirm receipts at the destination and report discrepancies separately.</p>
          </>}
        </>}
        {route&&<div className={styles.form+" "+local.lines}>
          <label>Route<select value={routeId} disabled={disabled} onChange={e=>choose(undefined,e.target.value)}>
            {routes.map(r=><option key={r.id} value={r.id}>{r.sourceLabel} to {r.destinationLabel}</option>)}</select></label>
          <p>Enter quantities for up to {route.maxLines} items. Stock is set aside at pick.</p>
          {opts?.items.map(item=><div key={item.variantId} className={local.line}>
            <Snapshot stock={item.source}/>{input(item.variantId,item.sku+" quantity ("+item.unit+")")}</div>)}
          {opts?.nextCursor&&<button disabled={disabled} onClick={()=>void load(undefined,undefined,opts.nextCursor!)}>More items</button>}
          {!busy&&!opts?.items.length&&<p>No eligible stock for this route.</p>}
          <button disabled={blocked||!opts?.items.length} data-variant="primary" onClick={submit}>Request transfer</button>
        </div>}
        {detail&&<div className={styles.form+" "+local.lines}>
          <strong>{detail.sourceLabel} to {detail.destinationLabel}</strong>
          <p className={local.meta}>Checked {time(detail.checkedAt)} / Version {detail.version}</p>
          {detail.state==="IN_TRANSIT"&&<p>Stock in transit is unavailable at both branches until accepted.</p>}
          {detail.state==="EXCEPTION"&&<p>{detail.lines.some(l=>positive(l.outstanding))?"Keep damage separate. Account for outstanding items before manager review.":"All items accounted for. Review the discrepancy before closing."}</p>}
          {leg&&contextVersion!==undefined&&<TransferBarcode key={[contextVersion,detail.id,detail.version,leg].join(":")}
            detail={detail} leg={leg} workspaceContextVersion={contextVersion} disabled={blocked}
            onDenied={()=>{clear();setError("Access changed. Refresh and check both branches with your Owner.");}}
            onConflict={()=>{setStale(true);setError("The transfer or stock changed. Refresh transfers and check the lines again.");}}/>}
          {receive&&<><label>Delivery reference<input id="reference" value={draft.reference??""} maxLength={48} disabled={disabled}
            onChange={e=>setDraft({...draft,reference:e.target.value})}/></label><p>Inspect each item. Leave unreceived quantities blank.</p></>}
          {detail.lines.map(l=><div className={local.line} key={l.lineId} id={"pick-"+l.lineId} tabIndex={leg==="PICK"?-1:undefined}>
            <strong>{l.sku} / {l.requested} {l.unit} requested</strong>{positive(l.picked)&&<p>Picked {l.picked} {l.unit}</p>}
            <dl>{[["Sent",l.dispatched],["Accepted",l.accepted],["Damaged",l.damaged],["Outstanding",l.outstanding]].map(([k,v])=>
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {l.source&&l.destination&&<><p>{detail.sourceLabel} / {l.source.pickedAllocation??"Unknown"} set aside for picks</p><Snapshot stock={l.source}/>
            <p>{detail.destinationLabel}</p><Snapshot stock={l.destination}/></>}
            {receive&&positive(l.outstanding)&&<div className={local.fields}>{input(l.lineId,"Accepted "+l.sku)}{input("d"+l.lineId,"Damaged "+l.sku)}</div>}
            {l.missing&&<p>Missing stock reported</p>}
          </div>)}
          {detail.lines.some(l=>l.source?.status==="MISMATCH")&&<p>Stock needs review. Posting is paused.</p>}
          <div className={styles.actions}>
            {detail.allowedActions.filter(k=>k!=="EXCEPTION").map(k=>
              <button key={k} data-variant={k==="CANCEL"?undefined:"primary"} disabled={blocked||!tag} onClick={()=>change(k)}>
                {k==="CANCEL"&&detail.allowedActions.includes("APPROVE")?"Decline request":actionLabels[k]}</button>)}
          </div>
          {missing&&<details><summary>Missing items</summary>{detail.lines.filter(l=>positive(l.outstanding)&&!l.missing).map(l=>
            <div key={l.lineId}>{input("m"+l.lineId,"Missing "+l.sku)}</div>)}
            <button disabled={blocked} onClick={()=>change("EXCEPTION")}>Report missing stock</button></details>}
          <details><summary>Transfer history</summary>{history?.items.map(f=><div key={f.version} className={local.line}>
            <strong>{actionLabels[f.action]} / {time(f.occurredAt)}</strong><p>{f.reason.toLowerCase().replaceAll("_"," ")} {f.deliveryRef}</p>
            {f.entries.map(e=><p key={e.lineId+e.kind}>{detail.lines.find(l=>l.lineId===e.lineId)?.sku} / {e.kind.toLowerCase()} {e.quantity}{" "}
              {e.reference&&<Link href={"/workspaces/inventory?branch="+e.branchId+"&location="+e.locationId+"&variant="+e.variantId+"&reference="+encodeURIComponent(e.reference)}>View movement</Link>}</p>)}
          </div>)}
          {history?.nextCursor&&<button disabled={disabled} onClick={()=>void load(undefined,undefined,history.nextCursor!)}>Earlier activity</button>}</details>
        </div>}
      </Panel>
    </div>
  </main>;
}
