"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {ApiError,BusinessOSApiClient} from "@businessos/api-client";
import type {CustomerPage,QuotationPage,QuotationOptions,QuotationDetail,QuotationSummary,QuotationSnapshot,
  QuotationInput,QuotationRevision,EnquiryPage} from "@businessos/api-contracts";
import {Panel,StatusBadge} from "@businessos/ui-web";
import {WorkspaceHeader} from "../navigation/workflows";
import {useNavigationGuard} from "../navigation/context";
import {Editor,money,when} from "./editor";
import styles from "../workspace.module.css";
import css from "../purchase-orders/orders.module.css";

type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
type Work=(api:BusinessOSApiClient,opt:Access)=>Promise<void>;
type Command=QuotationInput|QuotationRevision|"accept"|"convert";
const ref=(id:string)=>"QT-"+id.slice(0,8).toUpperCase();
function State({row}:{row:QuotationSummary}){
  return <StatusBadge tone={row.state==="EXPIRED"?"warning":row.state==="ACCEPTED"?"success":"info"}>
    {{DRAFT:"Draft",EXPIRED:"Expired",ACCEPTED:"Accepted",HANDOFF:"Order command saved"}[row.state]}</StatusBadge>;
}
function Breakdown({snapshot:s}:{snapshot:QuotationSnapshot}){
  return <div className={css.stack}>
    {s.lines.map(l=><div key={l.variantId} className={css.row}>
      <strong>{l.sku}</strong><span>{l.quantity} {l.unit} × {money(l.unitMinor)}</span>
      <small>{l.taxDisplay==="INCLUSIVE"?"Included tax":"Tax"} {money(l.taxMinor)}</small>
      <strong>{money(l.payableMinor??l.subtotalMinor)}</strong>
    </div>)}
    <div className={css.between}><span>Subtotal {money(s.subtotalMinor)}</span>
      <span>Pickup · Shipping {money(s.shippingMinor)}</span><strong>Total {money(s.payableMinor)}</strong></div>
    {s.depositMinor && <small>Requested deposit {money(s.depositMinor)} · No payment collected.</small>}
    {s.payableMinor===null && <p>Tax setup is incomplete. Configure pricing and revise before recording acceptance.</p>}
  </div>;
}

export function Quotations({followups}:{followups:boolean}){
  const [options,setOptions]=useState<QuotationOptions>(),[branchId,choose]=useState("");
  const [page,list]=useState<QuotationPage>(),[detail,view]=useState<QuotationDetail>();
  const [customers,found]=useState<CustomerPage>(),[editing,edit]=useState(false);
  const [busy,wait]=useState(true),[offline,disconnect]=useState(false),[error,report]=useState(""),[notice,tell]=useState("");
  const [pending,retry]=useState<{body:Command;key:string}>(),[decision,confirm]=useState(false);
  const [task,setTask]=useState<EnquiryPage|null>();
  const request=useRef<AbortController|null>(null),identity=useRef(""),dirty=useRef(false);
  const alert=useRef<HTMLParagraphElement>(null);
  const row=detail?.summary;
  const disabled=busy||offline;
  const canLeave=()=>!busy && (!dirty.current || window.confirm(pending?"Save unconfirmed. Check the list before trying again. Leave?":"Discard quotation changes?"));
  useNavigationGuard(canLeave);
  const clear=useCallback(()=>{
    setOptions(undefined);choose("");list(undefined);view(undefined);found(undefined);edit(false);confirm(false);
    setTask(undefined);tell("");dirty.current=false;retry(undefined);
  },[]);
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
        clear();identity.current="";report("Workspace or access changed. Refresh quotations.");return;
      }
      identity.current=key;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(err && [401,403,404].includes(err.status)){
        clear();report("Check owner access, active branch and item availability. Refresh quotations.");
      }else{
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute and try again.":
          "Could not load quotations. Refresh and try again.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(request.current===controller){request.current=null;wait(false);}
    }
  },[clear]);

  const load=useCallback((branch="")=>run(async(api,opt)=>{
    const rights=await api.getQuotationOptions({},opt);
    const id=branch||rights.branches[0]?.id||"";
    const data=id?await api.listQuotations({branchId:id},opt):undefined;
    if(opt.signal.aborted)return;
    clear();setOptions(rights);choose(id);list(data);
  }),[run,clear]);

  const read=useCallback(async(api:BusinessOSApiClient,opt:Access,id:string)=>{
    const data=await api.getQuotation(id,{},opt);
    const {branchId,customerId}=data.summary;
    const tasks=followups?await api.listEnquiries({branchId,customerId,open:"true"},opt).catch(()=>null):undefined;
    if(!opt.signal.aborted){view(data);edit(false);confirm(false);setTask(tasks);found(undefined);dirty.current=false;}
  },[followups]);
  const open=(id:string)=>void run((api,opt)=>read(api,opt,id));
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      request.current?.abort();request.current=null;identity.current="";wait(false);clear();report("Workspace changed. Refresh quotations.");
    });
    const leave=(event:BeforeUnloadEvent)=>{if(dirty.current)event.preventDefault();};
    const network=()=>disconnect(!navigator.onLine);
    window.addEventListener("beforeunload",leave);window.addEventListener("online",network);window.addEventListener("offline",network);
    network();if(navigator.onLine)void load();else wait(false);
    return ()=>{
      channel?.close();request.current?.abort();request.current=null;window.removeEventListener("beforeunload",leave);
      window.removeEventListener("online",network);window.removeEventListener("offline",network);
    };
  },[clear,load]);

  useEffect(()=>{
    function refresh(){
      if(!branchId||!navigator.onLine)return;
      if(editing||pending){
        void run(async(api,opt)=>{
          const rights=await api.getQuotationOptions({},opt);
          if(!opt.signal.aborted&&!rights.branches.some(b=>b.id===branchId)){clear();report("Branch access changed. Refresh quotations.");}
        });
      }else if(row)void run((api,opt)=>read(api,opt,row.id));
      else void load(branchId);
    }
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);
    const ms=row && !editing && !pending && ["ACCEPTED","DRAFT"].includes(row.state)?Date.parse(row.validUntil)-Date.now():0;
    const timer=ms>0 && ms<2147480000?window.setTimeout(refresh,ms+100):undefined;
    return ()=>{window.clearTimeout(timer);window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);};
  },[clear,load,run,read,row,editing,pending,branchId]);

  function save(body:Command,key=crypto.randomUUID() as string){
    dirty.current=true;
    void run(async(api,opt)=>{
      const access={...opt,idempotencyKey:key,ifMatch:'"'+row?.version+'"'};
      let result;
      try{
        result=body==="accept"?await api.acceptQuotation(row!.id,{confirmed:true},access):
          body==="convert"?await api.convertQuotation(row!.id,{confirmed:true},access):
          "branchId" in body?await api.createQuotation(body,{...opt,idempotencyKey:key}):
          await api.reviseQuotation(row!.id,body,access);
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError)||e.status>=500){retry({body,key});report("Save unconfirmed. Retry with the same request.");return;}
        retry(undefined);confirm(false);dirty.current=editing;throw e;
      }
      if(opt.signal.aborted)return;
      dirty.current=false;retry(undefined);edit(false);found(undefined);view(undefined);list(undefined);confirm(false);
      tell("Quotation saved. Refresh if history is unavailable.");
      await read(api,opt,result.id);
      if(!opt.signal.aborted)tell("Quotation saved.");
    });
  }
  const branch=options?.branches.find(b=>b.id===branchId);
  const back=()=>{if(canLeave())void load(branchId);};
  const locked=disabled||!!pending;
  const next=task?.items[0];
  return <main className={styles.page}>
    <WorkspaceHeader title={row?ref(row.id):editing?"Create quotation":"Quotations"}>
      <button disabled={disabled} onClick={back}>{editing||row?"All quotations":"Refresh"}</button>
      {!editing && !row && branch && <button disabled={disabled} data-variant="primary" onClick={()=>{edit(true);report("");}}>New quotation</button>}
    </WorkspaceHeader>
    <p role="alert" tabIndex={-1} ref={alert} className={styles.notice}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect before saving.":busy?"Checking quotations…":notice}</p>
    <div className={css.stack}>
      {pending && <button disabled={disabled} onClick={()=>save(pending.body,pending.key)}>Retry save</button>}
      {options && !branch && <Panel>No eligible branch. Check workspace setup and owner permissions.</Panel>}
      {branch && (editing||row) && <small>Branch · {branch.name}</small>}
      {editing && options && branch && <Editor branchId={branchId} options={options} detail={detail} busy={locked} customers={customers}
        cancel={()=>{if(canLeave()){if(row)open(row.id);else void load(branchId);}}} change={()=>{dirty.current=true;}} save={save}
        search={query=>void run(async(api,opt)=>{
          const data=await api.searchCustomers({branchId,query,cursor:null},opt);
          if(!opt.signal.aborted)found(data);
        })} lookup={query=>void run(async(api,opt)=>{
          const data=await api.getQuotationOptions({query},opt);
          if(opt.signal.aborted)return;
          if(!data.branches.some(b=>b.id===branchId)){clear();report("Branch access changed.");return;}
          setOptions(data);
        })}/>}
      {!editing && !row && branch && options && <Panel className={css.stack}>
        <div className={css.between}><h2>Customer quotations</h2>
          <label>Branch<select value={branchId} disabled={disabled} onChange={e=>void load(e.target.value)}>
            {options.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>
        {page && !page.items.length && <p>No quotations here yet. Create a draft to review current prices.</p>}
        {page?.items.map(item=><article key={item.id} className={css.row}>
          <div><strong>{item.customerName}</strong><small>{ref(item.id)} · Rev {item.revision}</small></div>
          <State row={item}/><small>Valid until {when(item.validUntil)}</small>
          <strong>{money(item.payableMinor??item.subtotalMinor)}{item.payableMinor===null?" subtotal":""}</strong>
          <button disabled={disabled} aria-label={"Open "+ref(item.id)} onClick={()=>open(item.id)}>Open</button>
        </article>)}
        {page?.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const more=await api.listQuotations({branchId,cursor:page.nextCursor!},opt);
          if(!opt.signal.aborted)list({...more,items:[...page.items,...more.items]});
        })}>Load more quotations</button>}
      </Panel>}
      {!editing && row && detail && <>
        <Panel className={css.stack}>
          <div className={css.between}><h2>{row.customerName} · Revision {row.revision}</h2><State row={row}/></div>
          <div className={css.between}><span>Valid until {when(row.validUntil)}</span>
            {task!==undefined && <small>{task===null?"Follow-up unavailable":next?(next.overdue?"Overdue review · ":"Next follow-up · ")+when(next.dueAt):"No open follow-up"}</small>}</div>
          <Breakdown snapshot={detail.snapshot}/>
          {row.commandId?<p>Draft order command {row.commandId.slice(0,8)} saved for revision {row.revision}. Order creation is pending. No stock reserved.</p>:
            <>
              <small>{row.state==="EXPIRED"?"Revise the expired quotation to continue.":row.state==="ACCEPTED"?
                "Conversion checks prices and stock again and saves a draft order command. No sale or stock reservation.":
                "Only record acceptance after the customer agrees to these terms. No stock is reserved."}</small>
              <div className={css.actions}>
                <button disabled={locked} onClick={()=>open(row.id)}>Reload</button>
                <button disabled={locked} data-variant={row.state==="EXPIRED"?"primary":undefined} onClick={()=>{edit(true);confirm(false);report("");}}>Revise</button>
                {row.state!=="EXPIRED" && (decision?<><button disabled={locked} onClick={()=>confirm(false)}>Cancel</button>
                  <button data-variant="primary" disabled={locked} onClick={()=>save(row.state==="ACCEPTED"?"convert":"accept")}>
                    {row.state==="ACCEPTED"?"Confirm draft command":"Confirm customer acceptance"}</button></>:
                  <button disabled={locked||row.payableMinor===null} data-variant="primary" onClick={()=>confirm(true)}>
                    {row.state==="ACCEPTED"?"Convert to order":"Record acceptance"}</button>)}
              </div>
            </>}
        </Panel>
        <Panel className={css.stack}>
          <h2>Revision history</h2>
          {detail.history.map(h=><details key={h.version}>
            <summary>Revision {h.revision} · {{CREATE:"Draft saved",REVISE:"Revised",ACCEPT:"Accepted",CONVERT:"Draft order command saved"}[h.action]} · {when(h.at)}</summary>
            <small>Owner {h.actorId.slice(0,8)} · Valid until {when(h.validUntil)}</small>
            <Breakdown snapshot={h.snapshot}/>
          </details>)}
          {detail.nextBefore && <button disabled={locked} onClick={()=>void run(async(api,opt)=>{
            const more=await api.getQuotation(row.id,{before:detail.nextBefore!},opt);
            if(opt.signal.aborted)return;
            if(more.summary.version!==row.version){report("The quotation changed. Reload to review it.");return;}
            view({...detail,history:[...detail.history,...more.history],nextBefore:more.nextBefore});
          })}>Earlier history</button>}
        </Panel>
      </>}
    </div>
  </main>;
}
