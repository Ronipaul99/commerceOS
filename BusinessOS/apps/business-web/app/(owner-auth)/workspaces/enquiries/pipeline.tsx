"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import Link from "next/link";
import {ApiError,BusinessOSApiClient} from "@businessos/api-client";
import type {CustomerPage,EnquiryPage,EnquiryDetail,EnquiryOptions,EnquirySummary} from "@businessos/api-contracts";
import {Panel,StatusBadge} from "@businessos/ui-web";
import {WorkspaceHeader} from "../navigation/workflows";
import {useNavigationGuard} from "../navigation/context";
import {Editor,label,ownerName,when} from "./editor";
import type {Branch,Command} from "./editor";
import styles from "../workspace.module.css";
import css from "../purchase-orders/orders.module.css";
import local from "./pipeline.module.css";

type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
type Work=(api:BusinessOSApiClient,opt:Access)=>Promise<void>;
type Stage=EnquirySummary["stage"];
type Filters={branchId:string;mine:boolean;due:boolean;stage:Stage|"";customer?:{id:string;name:string}};
const stages:Stage[]=["NEW","CONTACTED","QUOTED","WON","LOST","EXPIRED"];
const empty:Filters={branchId:"",mine:false,due:false,stage:""};
const query=(f:Filters)=>({branchId:f.branchId,...f.mine?{mine:"true" as const}:{},...f.due?{due:"true" as const}:{},
  ...f.stage?{stage:f.stage}:{},...f.customer?{customerId:f.customer.id}:{}});
const ref=(id:string)=>"EN-"+id.slice(0,8).toUpperCase();

function Task({lead,branch}:{lead:EnquirySummary;branch:Branch}){
  return <div>
    <StatusBadge tone={lead.overdue?"warning":lead.taskState==="COMPLETED"?"success":"neutral"}>
      {lead.taskState!=="OPEN"?label(lead.taskState):!lead.assigneeActive?"Reassign":lead.overdue?"Overdue":"Scheduled"}
    </StatusBadge>
    <small>{ownerName(branch,lead.assigneeId)} · {when(lead.dueAt)}</small>
  </div>;
}

function Leads({items,branch,board,open,disabled}:{items:EnquirySummary[];branch:Branch;board:boolean;open:(id:string)=>void;disabled:boolean}){
  function card(lead:EnquirySummary){
    return <article key={lead.id} className={board?local.tile:local.line}>
      <div><strong>{lead.interest}</strong><small>{lead.customerName??"Unlinked"} · {label(lead.channel)}</small></div>
      <div>{!board && <StatusBadge tone={lead.stage==="WON"?"success":"info"}>{label(lead.stage)}</StatusBadge>}
        <small>{ref(lead.id)}{lead.priority==="HIGH"?" · High priority":""}</small></div>
      <Task lead={lead} branch={branch}/>
      <button disabled={disabled} aria-label={"Open "+lead.interest} onClick={()=>open(lead.id)}>{lead.overdue?"Review":"Open"}</button>
    </article>;
  }
  if(!board)return <Panel><h2>Enquiry list</h2>{items.map(card)}</Panel>;
  return <div className={local.board}>{stages.map(stage=>{
    const rows=items.filter(item=>item.stage===stage);
    return <section key={stage} className={local.lane}>
      <div className={css.between}><h2>{label(stage)}</h2><StatusBadge>{rows.length}</StatusBadge></div>
      {rows.length?rows.map(card):<small>No entries</small>}
    </section>;
  })}</div>;
}

export function Pipeline(){
  const [options,permit]=useState<EnquiryOptions>(),[filters,filter]=useState<Filters>(empty);
  const [page,list]=useState<EnquiryPage>(),[detail,view]=useState<EnquiryDetail>();
  const [results,found]=useState<CustomerPage>(),[creating,create]=useState(false),[board,showBoard]=useState(false);
  const [busy,wait]=useState(true),[offline,disconnect]=useState(false),[error,report]=useState(""),[notice,tell]=useState("");
  const [pending,retry]=useState<{body:Command;key:string}>(),[conflict,stale]=useState(false);
  const request=useRef<AbortController|null>(null),identity=useRef(""),dirty=useRef(false);
  const alert=useRef<HTMLParagraphElement>(null);
  const disabled=busy||offline;
  const canLeave=()=>!busy && (!dirty.current || window.confirm(pending?"Save unconfirmed. Check the list before trying again. Leave?":"Discard unsaved enquiry changes?"));
  useNavigationGuard(canLeave);
  const clear=useCallback(()=>{
    permit(undefined);filter(empty);list(undefined);view(undefined);found(undefined);create(false);
    tell("");dirty.current=false;retry(undefined);stale(false);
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
        clear();identity.current="";report("Workspace or access changed. Refresh enquiries.");return;
      }
      identity.current=key;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(err && ([401,403,404].includes(err.status) || (check && err.status===409))){
        clear();report("Check owner access, workspace and enquiry availability.");
      }else{
        if(err?.status===409 && err.envelope.code!=="ENQUIRY_CONFLICT")stale(true);
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute and try again.":
          "Could not load enquiries. Refresh and check the directory.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(request.current===controller){request.current=null;wait(false);}
    }
  },[clear]);

  const load=useCallback((f:Filters,initial=false)=>run(async(api,opt)=>{
    const rights=await api.getEnquiryOptions(opt);
    const link=initial?new URLSearchParams(window.location.search).get("customer"):null;
    const customer=link?await api.getCustomer(link,opt):null;
    const next=customer?{...empty,branchId:customer.branchId,customer:{id:customer.canonicalId??customer.id,name:customer.name}}:
      {...f,branchId:f.branchId||rights.branches[0]?.id||""};
    const data=next.branchId?await api.listEnquiries(query(next),opt):undefined;
    if(opt.signal.aborted)return;
    clear();permit(rights);filter(next);list(data);
  }),[run,clear]);

  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      request.current?.abort();request.current=null;identity.current="";wait(false);clear();report("Workspace changed. Refresh enquiries.");
    });
    const leave=(event:BeforeUnloadEvent)=>{if(dirty.current)event.preventDefault();};
    const network=()=>{disconnect(!navigator.onLine);};
    window.addEventListener("beforeunload",leave);window.addEventListener("online",network);window.addEventListener("offline",network);
    network();if(navigator.onLine)void load(empty,true);else wait(false);
    return ()=>{
      channel?.close();request.current?.abort();request.current=null;window.removeEventListener("beforeunload",leave);
      window.removeEventListener("online",network);window.removeEventListener("offline",network);
    };
  },[clear,load]);

  useEffect(()=>{
    const refresh=()=>{
      if(!options || !navigator.onLine || document.hidden)return;
      void run(async(api,opt)=>{
        const current=await api.getEnquiryOptions(opt);
        if(opt.signal.aborted)return;
        if(!current.branches.some(b=>b.id===filters.branchId)){clear();report("Branch access changed. Refresh enquiries.");return;}
        permit(current);
        if(detail){
          const data=await api.getEnquiry(detail.summary.id,{},opt);
          if(opt.signal.aborted)return;
          if(data.summary.version!==detail.summary.version && (dirty.current||pending)){
            if(!pending){stale(true);report("This enquiry changed. Reload before continuing.");}
          }else if(!dirty.current && !pending)view(data);
        }else if(!creating){
          const data=await api.listEnquiries(query(filters),opt);
          if(!opt.signal.aborted)list(data);
        }
      },true);
    };
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);
    const timer=window.setInterval(refresh,60000);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);};
  },[run,filters,options,creating,detail,pending,clear]);

  function open(id:string){
    void run(async(api,opt)=>{
      const data=await api.getEnquiry(id,{},opt);
      if(!opt.signal.aborted){view(data);tell("");dirty.current=false;stale(false);retry(undefined);}
    });
  }
  const lead=detail?.summary;
  const branch=options?.branches.find(b=>b.id===filters.branchId);
  const back=()=>{if(canLeave())void load(filters);};
  function save(body:Command,key=crypto.randomUUID() as string){
    dirty.current=true;
    void run(async(api,opt)=>{
      tell("");
      const access={...opt,idempotencyKey:key,ifMatch:'"'+lead?.version+'"'};
      let result;
      try{
        result="interest" in body?await api.createEnquiry(body,{...opt,idempotencyKey:key}):
          body.action==="SCHEDULE"||body.action==="COMPLETE"?await api.updateEnquiryFollowup(lead!.id,body,access):
          await api.addEnquiryActivity(lead!.id,body,access);
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError)||e.status>=500){retry({body,key});report("Save unconfirmed. Retry the same request to recover the result.");return;}
        retry(undefined);throw e;
      }
      if(opt.signal.aborted)return;
      dirty.current=false;retry(undefined);create(false);found(undefined);view(undefined);list(undefined);stale(false);
      tell("Enquiry saved. Refresh if activity is unavailable.");
      const data=await api.getEnquiry(result.id,{},opt);
      if(!opt.signal.aborted){view(data);tell("Enquiry saved.");}
    });
  }
  const change=()=>{dirty.current=true;};
  return <main className={styles.page}>
    <WorkspaceHeader title={lead?lead.interest:creating?"Add enquiry":"Enquiries"}>
      <button disabled={disabled} onClick={back}>{creating||lead?"All enquiries":"Refresh"}</button>
      {!creating && !lead && branch && <button disabled={disabled} data-variant="primary" onClick={()=>{create(true);report("");tell("");}}>Add enquiry</button>}
    </WorkspaceHeader>
    <p role="alert" tabIndex={-1} ref={alert} className={styles.notice}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect before saving.":busy?"Checking enquiries…":notice}</p>
    <div className={css.stack}>
      {pending && <button disabled={disabled} onClick={()=>save(pending.body,pending.key)}>Retry save</button>}
      {conflict && lead && <button disabled={disabled} onClick={()=>{if(canLeave())open(lead.id);}}>Reload enquiry</button>}
      {options && !branch && <Panel>No eligible branch. Check branch access and workspace setup.</Panel>}
      {options && branch && (creating || detail) && <small>Branch · {branch.name}</small>}
      {lead && detail && branch && <Panel className={css.stack}>
        <div className={css.between}>
          <div><strong>{ref(lead.id)} · {label(lead.channel)}</strong><small>{lead.customerName??"Unlinked customer"} · {label(lead.priority)} priority</small></div>
          <StatusBadge tone={lead.stage==="WON"?"success":"info"}>{label(lead.stage)}</StatusBadge>
        </div>
        <div className={css.between}>
          <Task lead={lead} branch={branch}/>
          {detail.budgetMinor!==null && <strong>Budget {new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(Number(detail.budgetMinor)/100)}</strong>}
        </div>
        <small>{lead.phoneAllowed?"Phone permission recorded. Verify it again before contact.":"Internal review only. No outreach permission assumed."} No messages are sent.</small>
      </Panel>}
      {options && branch && (creating || (lead && !["WON","EXPIRED"].includes(lead.stage))) &&
        <Editor key={lead?lead.id+lead.version:"create"} branch={branch} self={options.self} photos={options.photos} lead={lead}
          customer={filters.customer} disabled={disabled||!!pending||conflict} save={save} cancel={back} change={change} results={results}
          find={text=>void run(async(api,opt)=>{
            const data=await api.searchCustomers({branchId:branch.id,query:text,cursor:null},opt);
            if(!opt.signal.aborted)found(data);
          })}/>}
      {lead && detail && branch && <Panel className={css.stack}>
        <h2>Activity history</h2>
        {detail.activities.map(item=><article key={item.version} className={local.event}>
          <div className={css.between}><strong>{label(item.action)} · {label(item.stage)}</strong><small>{when(item.at)}</small></div>
          <small>{ownerName(branch,item.actorId)} · Assigned to {ownerName(branch,item.assigneeId)} · {label(item.taskState)} · {when(item.dueAt)}</small>
          {item.reason && <small>{label(item.reason)}</small>}
          {item.note && <p>{item.note}</p>}
          {item.photo && <details><summary>View private photo</summary><img alt="Private enquiry attachment" src={"data:image/webp;base64,"+item.photo}/></details>}
        </article>)}
        {detail.nextBefore && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const older=await api.getEnquiry(lead.id,{before:detail.nextBefore!},opt);
          if(!opt.signal.aborted)view({...detail,activities:[...detail.activities,...older.activities],nextBefore:older.nextBefore});
        })}>Earlier activity</button>}
      </Panel>}
      {!creating && !detail && options && branch && <>
        <Panel className={css.stack}>
          {filters.customer && <div className={css.between}><strong>Customer · {filters.customer.name}</strong>
            <Link href="/workspaces/enquiries" onClick={()=>void load({...empty,branchId:branch.id})}>All customers</Link></div>}
          <div className={css.actions}>
            <label>Branch<select value={branch.id} disabled={disabled} onChange={e=>void load({...empty,branchId:e.target.value})}>
              {options.branches.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label>
            <label>Stage<select value={filters.stage} disabled={disabled} onChange={e=>void load({...filters,stage:e.target.value as Stage})}>
              <option value="">All stages</option>{stages.map(s=><option key={s} value={s}>{label(s)}</option>)}</select></label>
            <label>Assignment<select disabled={disabled} value={filters.mine?"mine":"all"} onChange={e=>void load({...filters,mine:e.target.value==="mine"})}>
              <option value="all">All owners</option><option value="mine">Assigned to me</option></select></label>
          </div>
          <div className={css.between}>
            <button disabled={disabled} aria-pressed={filters.due} data-variant={filters.due?"primary":undefined}
              onClick={()=>void load({...filters,due:!filters.due,stage:""})}>{filters.due?"Show all enquiries":"Overdue follow-ups"}</button>
            <div className={css.actions}>{["List","Board"].map(view=><button key={view} aria-pressed={board===(view==="Board")}
              data-variant={board===(view==="Board")?"primary":undefined} onClick={()=>showBoard(view==="Board")}>{view}</button>)}</div>
          </div>
        </Panel>
        {page?.nextCursor && <small>Showing {page.items.length} loaded enquiries. Load more below to see additional results.</small>}
        {page && (page.items.length?<Leads items={page.items} branch={branch} board={board} disabled={disabled} open={open}/>:
          <Panel>{filters.due?"No overdue follow-ups.":"No enquiries match this view."}</Panel>)}
        {page?.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const more=await api.listEnquiries({...query(filters),cursor:page.nextCursor!},opt);
          if(!opt.signal.aborted)list({...more,items:[...page.items,...more.items]});
        })}>Load more enquiries</button>}
      </>}
    </div>
  </main>;
}
