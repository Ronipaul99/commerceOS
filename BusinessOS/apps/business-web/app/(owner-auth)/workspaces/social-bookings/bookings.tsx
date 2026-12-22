"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import Link from "next/link";
import {ApiError,BusinessOSApiClient} from "@businessos/api-client";
import type {BookingDetail,BookingPage,BookingSummary,SocialOptions} from "@businessos/api-contracts";
import {Panel,StatusBadge} from "@businessos/ui-web";
import {WorkspaceHeader} from "../navigation/workflows";
import {useNavigationGuard} from "../navigation/context";
import styles from "../workspace.module.css";
import css from "../purchase-orders/orders.module.css";
import local from "./bookings.module.css";

type State=BookingSummary["state"];
type Action="request"|"cancel"|"convert";
type Intent={action:Action;key:string;id:string;version:number;proof:string;amountMinor:string};
type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
type Work=(api:BusinessOSApiClient,opt:Access)=>Promise<void>;
const when=(date:string)=>new Date(date).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"medium"});
const money=(text:string)=>"₹"+(BigInt(text)/100n).toLocaleString("en-IN")+"."+text.padStart(2,"0").slice(-2);
const names={ACTIVE:"Active",RELEASED:"Released",EXPIRED:"Expired",CONSUMED:"Allocated"};
const reasons:Record<string,string>={
  STOCK_UNAVAILABLE:"Stock needs review. Check inventory before continuing.",
  PRICE_UNAVAILABLE:"A current social price and configured tax treatment are required for requests and allocation.",
  POLICY_PAUSED:"New commitments are paused.",
  DESTINATION_UNAVAILABLE:"Allocation is unavailable. You can still cancel this hold.",
  EXPIRED:"This hold expired. Return to live sessions to check availability.",
  RELEASED:"This hold was released.",
  CONSUMED:"Stock allocated in test mode. No order or payment created."
};

export function Bookings({initial}:{initial:string}){
  const [options,setOptions]=useState<SocialOptions>(),[branch,choose]=useState("");
  const [page,list]=useState<BookingPage>(),[detail,view]=useState<BookingDetail>();
  const [status,filter]=useState<State>("ACTIVE"),[action,decide]=useState<Action>();
  const [pending,retry]=useState<Intent>(),[amount,enter]=useState("");
  const [busy,wait]=useState(true),[offline,disconnect]=useState(false),[error,report]=useState(""),[notice,tell]=useState("");
  const [seconds,tick]=useState(0);
  const request=useRef<AbortController|null>(null),identity=useRef(""),dirty=useRef(false);
  const alert=useRef<HTMLParagraphElement>(null),form=useRef<HTMLFormElement>(null);
  const trigger=useRef<Action|null>(null);
  const canLeave=()=>!busy && (!dirty.current||window.confirm(pending?"Save unconfirmed. Check the booking before trying again. Leave?":"Discard this action?"));
  useNavigationGuard(canLeave);
  const reset=useCallback(()=>{decide(undefined);retry(undefined);enter("");dirty.current=false;},[]);
  const clear=useCallback(()=>{
    reset();setOptions(undefined);choose("");list(undefined);view(undefined);tell("");filter("ACTIVE");
  },[reset]);
  const run=useCallback(async(work:Work)=>{
    if(request.current||!navigator.onLine)return;
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    wait(true);report("");tell("");
    try{
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,spaces]=await Promise.all([api.getOwnerSession({signal}),api.listWorkspaces({},{signal})]);
      if(signal.aborted)return;
      const ctx=spaces.activeContext;
      if(!ctx||session.state!=="ACTIVE"){clear();identity.current="";report("Sign in and choose an active workspace.");return;}
      const key=JSON.stringify([ctx.tenantId,ctx.membershipId,ctx.contextVersion,session.userId,session.assurance]);
      if(identity.current && identity.current!==key){
        clear();identity.current="";report("Workspace or access changed. Refresh bookings.");return;
      }
      identity.current=key;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(err && [401,403,404].includes(err.status)){
        clear();report("Check owner access, active branch and item availability. Refresh bookings.");
      }else{
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute and try again.":
          "Could not load bookings. Refresh and try again.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(request.current===controller){request.current=null;wait(false);}
    }
  },[clear]);


  const show=useCallback((data:BookingDetail)=>{
    choose(data.branchId);view(data);list(undefined);
    tick(Math.max(0,Math.ceil((Date.parse(data.expiresAt)-Date.parse(data.checkedAt))/1000)));
  },[]);
  const load=useCallback((target="",selected="",state:State="ACTIVE")=>run(async(api,opt)=>{
    const rights=await api.getSocialOptions({},opt);
    const id=selected||rights.branches[0]?.id||"";
    const data=target?await api.getSocialBooking(target,opt):undefined;
    const records=!target&&id?await api.listSocialBookings({branchId:id,state},opt):undefined;
    if(opt.signal.aborted)return;
    reset();setOptions(rights);filter(state);
    window.history.replaceState(window.history.state,"",window.location.pathname+(data?"?id="+data.id:""));
    if(data)show(data);
    else{choose(id);view(undefined);list(records);}
  }),[reset,show,run]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      request.current?.abort();request.current=null;identity.current="";wait(false);clear();report("Workspace changed. Refresh bookings.");
    });
    const leave=(event:BeforeUnloadEvent)=>{if(dirty.current)event.preventDefault();};
    const network=()=>disconnect(!navigator.onLine);
    window.addEventListener("beforeunload",leave);window.addEventListener("online",network);window.addEventListener("offline",network);
    network();if(navigator.onLine)void load(initial);else wait(false);
    return ()=>{
      channel?.close();request.current?.abort();request.current=null;window.removeEventListener("beforeunload",leave);
      window.removeEventListener("online",network);window.removeEventListener("offline",network);
    };
  },[clear,load,initial]);



  useEffect(()=>{
    if(!detail||detail.state!=="ACTIVE")return;
    const deadline=performance.now()+Date.parse(detail.expiresAt)-Date.parse(detail.checkedAt);
    const id=window.setInterval(()=>{
      const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));
      tick(left);
      if(!left && !pending && !request.current && navigator.onLine){
        window.clearInterval(id);
        void load(detail.id,branch,status);
      }
    },1000);
    return ()=>window.clearInterval(id);
  },[detail,branch,status,load,pending]);
  useEffect(()=>{
    function refresh(){
      if(!branch||document.hidden)return;
      if(pending||action){
        void run(async(api,opt)=>{
          if(!detail)return;
          const latest=await api.getSocialBooking(detail.id,opt);
          if(opt.signal.aborted||pending)return;
          const stale=latest.version!==detail.version||latest.state!==detail.state||latest.price?.priceProof!==detail.price?.priceProof;
          if(stale){reset();show(latest);report("Booking or terms changed. Review the current details.");}
        });
      }else void load(detail?.id,branch,status);
    }
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);
    return ()=>{window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);};
  },[detail,branch,status,load,run,pending,action,reset,show]);
  useEffect(()=>{if(action)form.current?.querySelector<HTMLElement>("input,button")?.focus();},[action]);

  function save(intent:Intent){
    void run(async(api,opt)=>{
      const access={...opt,idempotencyKey:intent.key,ifMatch:'"'+intent.version+'"'};
      try{
        if(intent.action==="request")await api.requestBookingPayment(intent.id,{amountMinor:intent.amountMinor,priceProof:intent.proof},access);
        else if(intent.action==="convert")await api.convertSocialBooking(intent.id,{confirmed:true,priceProof:intent.proof},access);
        else await api.cancelSocialBooking(intent.id,{confirmed:true},access);
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError)||e.status>=500){
          retry(intent);report("Save unconfirmed. Retry the same request to check its outcome.");return;
        }
        retry(undefined);
        if(e.status===409){
          reset();const latest=await api.getSocialBooking(intent.id,opt);
          if(!opt.signal.aborted)show(latest);
        }
        throw e;
      }
      if(opt.signal.aborted)return;
      reset();
      tell("Action recorded. Refresh to check the latest state.");
      const latest=await api.getSocialBooking(intent.id,opt);
      if(!opt.signal.aborted){
        show(latest);
        tell(intent.action==="request"?"Request recorded. No message sent or money collected.":"Booking updated.");
      }
    });
  }
  function submit(){
    if(!action||!detail)return;
    const [whole="",part=""]=amount.split(".");
    const minor=/^\d{1,17}(\.\d{1,2})?$/.test(amount)?BigInt(whole+part.padEnd(2,"0")):0n;
    if(action==="request" && (!detail.price||minor<1n||minor>BigInt(detail.price.payableMinor))){
      report("Enter an amount above zero within the total, with at most two decimal places.");
      form.current?.querySelector("input")?.focus();return;
    }
    save({action,key:crypto.randomUUID(),id:detail.id,version:detail.version,amountMinor:String(minor),proof:detail.price?.priceProof??""});
  }
  const disabled=busy||offline;
  const blocked=disabled||!!pending;
  const outlet=options?.branches.find(b=>b.id===branch)?.name;
  function button(kind:Action,label:string,allowed:boolean){
    return <button data-variant={kind==="convert"?"primary":undefined} disabled={blocked||!seconds||!allowed}
      data-booking-action={kind} onClick={()=>{trigger.current=kind;dirty.current=true;decide(kind);report("");tell("");}}>{label}</button>;
  }

  return <main className={styles.page}>
    <WorkspaceHeader title={detail?detail.customerName:"Social bookings"}>
      {detail && <button disabled={disabled} onClick={()=>{if(canLeave())void load("",branch,status);}}>All bookings</button>}
      <button disabled={blocked} onClick={()=>{if(canLeave())void load(detail?.id,branch,status);}}>Refresh</button>
    </WorkspaceHeader>
    <p className={styles.notice} role="alert" tabIndex={-1} ref={alert}>{error}</p>
    <p className={styles.notice} role="status">{offline?"Offline. Reconnect to verify stock.":busy?"Checking booking…":notice}</p>
    <div className={css.stack}>
      {pending && <button disabled={disabled} onClick={()=>save(pending)}>Retry save</button>}
      {options && !branch && <Panel>No eligible branch. Check workspace setup and permissions.</Panel>}
      {!detail && page && options && <Panel className={css.stack}>
        <div className={css.actions}>
          <label>Branch<select disabled={blocked} value={branch} onChange={e=>void load("",e.target.value,status)}>
            {options.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Hold status<select value={status} disabled={blocked} onChange={e=>void load("",branch,e.target.value as State)}>
            {Object.entries(names).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
        </div>
        <div className={css.between}><h2>{names[status]} holds</h2><small>Checked {when(page.checkedAt)}</small></div>
        {!page.items.length && <p>No matching holds. <Link href="/workspaces/social-sessions">Go to live sessions</Link></p>}
        {page.items.map(item=><article className={css.row} key={item.id}>
          <strong>{item.customerName}</strong><span>{item.sku} × {item.quantity} {item.unit}</span>
          <small>Sales {item.assigneeId.slice(0,8)} · Session {item.sessionId.slice(0,8)}</small>
          <small>Deadline {when(item.expiresAt)}</small>
          <button disabled={blocked} aria-label={"View "+item.customerName+" "+item.sku}
            onClick={()=>void load(item.id,branch,status)}>View booking</button>
        </article>)}
        {page.nextCursor && <button disabled={blocked} onClick={()=>void run(async(api,opt)=>{
          const more=await api.listSocialBookings({branchId:branch,state:status,cursor:page.nextCursor!},opt);
          if(!opt.signal.aborted)list({...more,items:[...page.items,...more.items]});
        })}>Load more</button>}
      </Panel>}
      {detail && <>
        <Panel className={css.stack}>
          <div className={css.between}>
            <h2>{detail.sku} × {detail.quantity} {detail.unit}</h2>
            <StatusBadge tone={detail.state==="ACTIVE"&&seconds?"success":"neutral"}>{names[detail.state]}</StatusBadge>
          </div>
          <div className={css.between}>
            <strong>{outlet} · Sales {detail.assigneeId.slice(0,8)}</strong>
            {detail.state==="ACTIVE" && <strong role="timer">{seconds?Math.floor(seconds/60)+"m "+seconds%60+"s remaining":"Deadline reached"}</strong>}
          </div>
          <small>Deadline {when(detail.expiresAt)} · Session {detail.sessionId.slice(0,8)}</small>
          <div className={local.stock}>{(["onHand","reserved","allocated","available"] as const).map((key,i)=>
            <div key={key}><small>{["On hand","Reserved","Allocated","Available"][i]}</small><strong>{detail[key]??"—"}</strong></div>)}</div>
          {detail.state==="ACTIVE" && detail.available==="0" && <small>The reserved quantity includes this hold. No extra stock is needed to allocate it.</small>}
          <div className={css.between}>
            {detail.price && <strong>Current total {money(detail.price.payableMinor)}</strong>}
            {detail.request && <strong>Requested {money(detail.request.amountMinor)}</strong>}
          </div>
          {detail.request && <small>Recorded by {detail.request.actorId.slice(0,8)} · {when(detail.request.recordedAt)} · Payment unverified</small>}
          {detail.reason && <p role="status">{reasons[detail.reason]}</p>}
          {detail.state==="ACTIVE" && !action && <div className={css.actions}>
            {button("cancel","Cancel hold",detail.canCancel)}
            {!detail.request && button("request","Record payment request",detail.canRequest)}
            {button("convert","Convert to allocation",detail.canConvert)}
          </div>}
          {action && <form ref={form} className={css.stack} onSubmit={e=>{e.preventDefault();submit();}}>
            <h2>{action==="request"?"Record payment request":action==="cancel"?"Release this hold?":"Allocate held stock?"}</h2>
            {action==="request"?<>
              <label>Amount (INR)<input required disabled={blocked} inputMode="decimal" value={amount} onChange={e=>{enter(e.target.value);report("");}}/></label>
              <p>This records a request only. No message will be sent or payment collected.</p></>:
              <p>{action==="convert"?"Test allocation only. No sales order or payment will be created. This cannot be undone.":"Release this quantity back to available stock. A new hold requires a new booking."}</p>}
            <small>{detail.sku} × {detail.quantity} {detail.unit} · {outlet} · Location {detail.locationId.slice(0,8)}</small>
            <div className={css.actions}>
              <button type="button" disabled={blocked} onClick={()=>{reset();report("");requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[data-booking-action="'+trigger.current+'"]')?.focus());}}>Back</button>
              <button data-variant="primary" disabled={blocked||!seconds}>{action==="request"?"Record request":action==="cancel"?"Confirm release":"Confirm allocation"}</button>
            </div>
          </form>}
          <small>Booking {detail.id} · Checked {when(detail.checkedAt)}</small>
          {detail.allocationLineId && <small>Allocation {detail.allocationLineId}</small>}
          <Link href="/workspaces/social-sessions" onClick={e=>{if(!canLeave())e.preventDefault();}}>Live sessions</Link>
        </Panel>
      </>}
    </div>
  </main>;
}
