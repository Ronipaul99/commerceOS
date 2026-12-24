"use client";

import Link from "next/link";
import {useContext,useCallback,useEffect,useRef,useState} from "react";
import {ApiError,BusinessOSApiClient} from "@businessos/api-client";
import type {CustomerPage,SocialPage,SocialOptions,SocialSessionDetail,SocialHoldInput,SocialQueueInput,SocialSessionInput} from "@businessos/api-contracts";
import {Panel,StatusBadge} from "@businessos/ui-web";
import {WorkspaceHeader} from "../navigation/workflows";
import {NavigationContext,useNavigationGuard} from "../navigation/context";
import styles from "../workspace.module.css";
import css from "../purchase-orders/orders.module.css";
import local from "./sessions.module.css";

type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
type Work=(api:BusinessOSApiClient,opt:Access)=>Promise<void>;
type Command=SocialSessionInput|SocialQueueInput|SocialHoldInput|"close";
const when=(date:string)=>new Date(date).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"medium"});
function value(form:HTMLFormElement,key:string){return String(new FormData(form).get(key)??"").trim();}

export function LiveSessions(){
  const bookings=useContext(NavigationContext)?.allowed.has("bookings");
  const [options,setOptions]=useState<SocialOptions>(),[branchId,choose]=useState("");
  const [page,list]=useState<SocialPage>(),[detail,view]=useState<SocialSessionDetail>();
  const [customers,found]=useState<CustomerPage>(),[editing,edit]=useState(false);
  const [selected,select]=useState(0),[adding,add]=useState(false);
  const [shopper,pick]=useState<{id:string;name:string}>();
  const [filter,search]=useState(""),[sku,type]=useState("");
  const [busy,wait]=useState(true),[offline,disconnect]=useState(false),[error,report]=useState(""),[notice,tell]=useState("");
  const [pending,retry]=useState<{body:Command;key:string}>(),[decision,confirm]=useState(false);

  const request=useRef<AbortController|null>(null),identity=useRef(""),dirty=useRef(false);
  const alert=useRef<HTMLParagraphElement>(null);
  const row=detail?.summary;
  const disabled=busy||offline;
  const canLeave=()=>!busy && (!dirty.current || window.confirm(pending?"Save unconfirmed. Check the list before trying again. Leave?":"Discard session changes?"));
  useNavigationGuard(canLeave);
  const clear=useCallback(()=>{
    setOptions(undefined);choose("");list(undefined);view(undefined);found(undefined);edit(false);confirm(false);
    select(0);pick(undefined);search("");add(false);type("");tell("");dirty.current=false;retry(undefined);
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
        clear();identity.current="";report("Workspace or access changed. Refresh sessions.");return;
      }
      identity.current=key;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(err && [401,403,404].includes(err.status)){
        clear();report("Check owner access, active branch and item availability. Refresh sessions.");
      }else{
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute and try again.":
          "Could not load sessions. Refresh and try again.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(request.current===controller){request.current=null;wait(false);}
    }
  },[clear]);

  const load=useCallback((branch="")=>run(async(api,opt)=>{
    const rights=await api.getSocialOptions({},opt);
    const id=branch||rights.branches[0]?.id||"";
    const data=id?await api.listSocialSessions({branchId:id},opt):undefined;
    if(opt.signal.aborted)return;
    clear();setOptions(rights);choose(id);list(data);
  }),[run,clear]);


  const read=useCallback(async(api:BusinessOSApiClient,opt:Access,id:string,reset=true)=>{
    const [data,rights]=await Promise.all([api.getSocialSession(id,{},opt),api.getSocialOptions({branchId,...(!reset&&sku?{query:sku}:{})},opt)]);
    if(opt.signal.aborted)return;
    view(data);setOptions(rights);
    if(reset||data.summary.endedAt){
      edit(false);confirm(false);found(undefined);pick(undefined);search("");type("");add(false);dirty.current=false;
    }
  },[branchId,sku]);
  const open=(id:string)=>{select(0);void run((api,opt)=>read(api,opt,id));};
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      request.current?.abort();request.current=null;identity.current="";wait(false);clear();report("Workspace changed. Refresh sessions.");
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
      if(!branchId||!navigator.onLine||document.hidden)return;
      if(pending||editing){
        void run(async(api,opt)=>{
          const rights=await api.getSocialOptions({branchId},opt);
          if(!opt.signal.aborted&&!rights.branches.some(b=>b.id===branchId)){clear();report("Branch access changed.");}
        });
      }else if(row)void run((api,opt)=>read(api,opt,row.id,false));
      else void load(branchId);
    }
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);
    const first=detail?.timeline.filter(h=>h.state==="ACTIVE").map(h=>Date.parse(h.expiresAt)-Date.parse(detail.checkedAt))
      .sort((a,b)=>a-b)[0];
    const poll=()=>{
      if(document.activeElement?.matches("input,select,textarea")||decision||error)return;
      refresh();
    };
    const timer=detail && !pending && (!row?.endedAt||detail.report.active)?
      window.setInterval(poll,Math.max(3000,Math.min(30000,(first??30000)+150))):undefined;
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);};
  },[clear,load,run,read,row,detail,editing,pending,branchId,decision,error]);

  function save(body:Command,key=crypto.randomUUID() as string){
    dirty.current=true;
    void run(async(api,opt)=>{
      const access={...opt,idempotencyKey:key,ifMatch:'"'+row?.version+'"'};
      let result;
      try{
        result=body==="close"?await api.closeSocialSession(row!.id,{confirmed:true},access):
          "branchId" in body?await api.startSocialSession(body,{...opt,idempotencyKey:key}):
          "customerId" in body?await api.holdSocialItem(row!.id,body,access):
          await api.queueSocialProduct(row!.id,body,access);
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError)||e.status>=500){retry({body,key});report("Save unconfirmed. Retry with the same request.");return;}
        retry(undefined);confirm(false);
        if(e.status===409 && row)await read(api,opt,row.id,false);
        throw e;
      }
      if(opt.signal.aborted)return;
      dirty.current=false;retry(undefined);edit(false);found(undefined);view(undefined);list(undefined);confirm(false);
      if(body!=="close" && "variantId" in body)select(result.version);
      tell("Saved. Refresh the session to check its current status.");
      await read(api,opt,result.id);
      if(!opt.signal.aborted)tell(result.expiresAt?"Hold recorded. Check the timeline for its current status.":
        body==="close"?"Session closed.":"Saved.");
    });
  }
  const branch=options?.branches.find(b=>b.id===branchId);
  const back=()=>{if(canLeave())void load(branchId);};
  const locked=disabled||!!pending;
  const host=row?.hostId===options?.self;
  const current=detail?.queue.find(q=>q.version===selected)??detail?.queue[0];
  const person=(id:string)=>options?.assignees.find(m=>m.id===id)?.label??"Member "+id.slice(0,8);
  const change=()=>{dirty.current=true;};
  const people=options?.assignees.map(m=><option key={m.id} value={m.id}>{m.label}</option>);
  const totals=detail?.report;
  const statistics=totals && <div className={local.stats}>
    <span>Holds <strong>{totals.total}</strong></span><span>Active <strong>{totals.active}</strong></span>
    <span>Expired <strong>{totals.expired}</strong></span><span>Released <strong>{totals.released}</strong></span>
    <span>Consumed <strong>{totals.consumed}</strong></span>
  </div>;
  return <main className={styles.page}>
    <WorkspaceHeader title={row?row.reference:editing?"Start live session":"Live sessions"}>
      <button disabled={disabled} onClick={back}>{editing||row?"All sessions":"Refresh"}</button>
      {!editing && !row && branch && <button disabled={disabled} data-variant="primary" onClick={()=>{edit(true);report("");}}>Start session</button>}
    </WorkspaceHeader>
    <p role="alert" tabIndex={-1} ref={alert} className={styles.notice}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect before promising stock.":busy?"Checking session…":notice}</p>
    <div className={css.stack}>
      {pending && <button disabled={disabled} onClick={()=>save(pending.body,pending.key)}>Retry save</button>}
      {options && !branch && <Panel>No eligible branch. Check setup and owner permissions.</Panel>}
      {editing && branch && <Panel className={css.stack}>
        <h2>{branch.name} · Hosted by you</h2>
        <form onChange={change} onSubmit={e=>{
          e.preventDefault();const form=e.currentTarget;
          save({branchId,reference:value(form,"reference"),link:value(form,"link"),channel:value(form,"channel") as SocialSessionInput["channel"]});
        }}>
          <fieldset disabled={locked} className={css.stack}>
            <div className={css.actions}>
              <label>Session reference<input name="reference" maxLength={100} required placeholder="Name this sale"/></label>
              <label>Channel<select name="channel" required defaultValue=""><option value="" disabled>Select a channel</option>
                <option value="INSTAGRAM">Instagram</option><option value="FACEBOOK">Facebook</option>
                <option value="WHATSAPP">WhatsApp</option><option value="OTHER">Other</option></select></label>
            </div>
            <label>Session link (optional)<input type="url" name="link" maxLength={500} placeholder="https://"/></label>
            <small>Manual entry only. Use a public HTTPS link without query parameters. No messages are read or sent.</small>
            <div className={css.actions}><button type="button" onClick={back}>Cancel</button><button data-variant="primary">Go live</button></div>
          </fieldset>
        </form>
      </Panel>}
      {!editing && !row && branch && options && <Panel className={css.stack}>
        <div className={css.between}><h2>Session history</h2>
          <label>Branch<select value={branchId} disabled={disabled} onChange={e=>void load(e.target.value)}>
            {options.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>
        {page && !page.items.length && <p>No sessions yet. Start a sale to queue stock and record customer holds.</p>}
        {page?.items.map(item=><article key={item.id} className={css.row}>
          <strong>{item.reference}</strong><small>{item.channel}</small>
          <StatusBadge tone={item.endedAt?"neutral":"success"}>{item.endedAt?"Closed":"Live"}</StatusBadge>
          <small>{when(item.startedAt)}</small>
          <button disabled={disabled} aria-label={"Open "+item.reference} onClick={()=>open(item.id)}>{item.endedAt?"Report":"Open"}</button>
        </article>)}
        {page?.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
          const more=await api.listSocialSessions({branchId,cursor:page.nextCursor!},opt);
          if(!opt.signal.aborted)list({...more,items:[...page.items,...more.items]});
        })}>Load more sessions</button>}
      </Panel>}
      {detail && row && totals && options && <>
        <Panel className={css.stack}>
          <div className={css.between}>
            <StatusBadge tone={row.endedAt?"neutral":"success"}>{row.endedAt?"Closed":"Live"}</StatusBadge>
            <strong>{branch?.name} · {row.channel} · Host {host?"You":person(row.hostId)}</strong>
            <div className={css.actions}>
              <button disabled={locked} onClick={()=>void run((api,opt)=>read(api,opt,row.id,false))}>Refresh stock</button>
              {!row.endedAt && !decision && <button disabled={locked} onClick={()=>confirm(true)}>Close session</button>}
            </div>
          </div>
          {decision && <div className={css.stack}>
            <strong>Stop new holds and discard unfinished entry? Existing holds keep their own deadlines. You cannot reopen this session.</strong>
            <div className={css.actions}>
              <button disabled={locked} onClick={()=>confirm(false)}>Keep open</button>
              <button disabled={locked} onClick={()=>save("close")}>Confirm close</button>
            </div>
          </div>}
          {row.endedAt?<><h2>Session report</h2>
          <small>Started {when(row.startedAt)}{row.endedAt && " · Closed "+when(row.endedAt)} · Checked {when(detail.checkedAt)}</small>
          {detail.link && <small>Session link · {detail.link}</small>}
            {statistics}</>:
            <details className={local.more}>
              <summary>{totals.active} active · {totals.total} total · Session details</summary>
          <small>Started {when(row.startedAt)}{row.endedAt && " · Closed "+when(row.endedAt)} · Checked {when(detail.checkedAt)}</small>
          {detail.link && <small>Session link · {detail.link}</small>}
              {statistics}
            </details>}
          {!row.endedAt && !host && <small>Only the host can add products or record holds.</small>}
        </Panel>
        <Panel className={css.stack}>
          <div className={css.between}><h2>Product queue · {detail.queue.length}</h2>
            {host && current && !row.endedAt && <button disabled={locked||decision} onClick={()=>{
              if(!canLeave())return;
              add(!adding);dirty.current=false;pick(undefined);search("");found(undefined);
            }}>{adding?"Back to entry":"Add product"}</button>}
          </div>
          {!!detail.queue.length && <div className={local.queue}>
            {detail.queue.map((q,i)=><button key={q.version} aria-pressed={q===current}
              data-variant={q===current?"primary":undefined} disabled={locked||decision}
              onClick={()=>{if((q===current&&!adding)||!canLeave())return;
                select(q.version);add(false);pick(undefined);found(undefined);search("");dirty.current=false;
              }}>{i+1}. {q.sku} · {person(q.assigneeId)}</button>)}
          </div>}
          {host && !row.endedAt && (!current||adding) && <>
            <form className={css.actions} onSubmit={e=>{
              e.preventDefault();void run(async(api,opt)=>{
                const data=await api.getSocialOptions({branchId,query:sku},opt);
                if(!opt.signal.aborted)setOptions(data);
              });
            }}>
              <label>Find SKU<input value={sku} disabled={locked||decision} onChange={e=>type(e.target.value)} maxLength={80}/></label>
              <button disabled={locked||decision}>Search products</button>
            </form>
            {options.more && <small>Showing the first matches. Narrow your SKU search.</small>}
            {!options.products.length?<p>No matching products. Check stock setup or try another SKU.</p>:
              <form onChange={change} onSubmit={e=>{
                e.preventDefault();const form=e.currentTarget;
                save({variantId:value(form,"product"),assigneeId:value(form,"staff")});
              }}>
                <fieldset className={css.actions} disabled={locked||decision}>
                  <label>Product<select name="product" required defaultValue=""><option value="" disabled>Choose SKU</option>
                    {options.products.map(q=><option key={q.id} value={q.id}>{q.sku}</option>)}</select></label>
                  <label>Assign to<select name="staff" defaultValue={options.self} required>{people}</select></label>
                  <button data-variant="primary">Queue product</button>
                </fieldset>
              </form>}
          </>}
          {!current && (row.endedAt||!host) && <p>No products queued.</p>}
          {current && !adding && <>
            <div className={css.between}><strong>{current.sku} · {current.unit}</strong>
              <strong>Available {current.available??"—"}</strong></div>
            <small>On hand {current.onHand??"—"} · Reserved {current.reserved??"—"} · Allocated {current.allocated??"—"}</small>
            {host && !row.endedAt && (!current.enabled||Number(current.available)<=0?
              <p role="status">{current.available===null?"Stock cannot be verified. Check inventory before promising a hold.":
                "Unavailable. Refresh stock or select another product."}</p>:
              <>
                <form className={css.actions} onSubmit={e=>{
                  e.preventDefault();void run(async(api,opt)=>{
                    const data=await api.searchCustomers({branchId,query:filter,cursor:null},opt);
                    if(!opt.signal.aborted)found(data);
                  });
                }}>
                  <label>Find customer<input required disabled={locked||decision} value={filter} onChange={e=>{
                    change();search(e.target.value);found(undefined);pick(undefined);
                  }}/></label>
                  <button disabled={locked||decision}>Search customers</button>
                </form>
                {customers && !customers.items.length && <p>No matches. Check the customer name.</p>}
                {customers?.items.map(c=><div className={css.between} key={c.id}>
                  <small>{c.name} · {c.id.slice(0,8)}</small>
                  <button disabled={locked||decision} onClick={()=>{pick(c);found(undefined);search(c.name);change();}}>Use {c.name}</button>
                </div>)}
                {shopper && <form key={current.version} onChange={change} onSubmit={e=>{
                  e.preventDefault();const form=e.currentTarget;
                  save({queueVersion:current.version,customerId:shopper.id,assigneeId:value(form,"staff"),
                    quantity:value(form,"quantity"),note:value(form,"note")});
                }}>
                  <fieldset disabled={locked||decision} className={css.stack}>
                    <legend>Hold for {shopper.name}</legend>
                    <div className={css.actions}>
                      <label>Quantity<input name="quantity" required inputMode="decimal" defaultValue="1"/></label>
                      <label>Credit to<select name="staff" required key={options.assignees.map(m=>m.id).join()} defaultValue={options.assignees.some(m=>m.id===current.assigneeId)?current.assigneeId:""}>
                        <option value="" disabled>Choose active staff</option>{people}</select></label>
                    </div>
                    <label>Internal note (optional)<input name="note" maxLength={400}/></label>
                    <div className={css.actions}><small>Hold lasts {detail.ttlSeconds} seconds. No message will be sent.</small>
                      <button data-variant="primary">Place hold</button></div>
                  </fieldset>
                </form>}
              </>)}
          </>}
        </Panel>
        <Panel className={css.stack}>
          <h2>Customer timeline</h2>
          {!totals.total && <p>No holds recorded yet.</p>}
          {detail.timeline.map(h=><article className={local.entry} key={h.version}>
            <div className={css.between}><strong>{h.customerName} · {h.sku} × {h.quantity} {h.unit}</strong>
              <StatusBadge tone={h.state==="ACTIVE"?"success":"neutral"}>{h.state}</StatusBadge></div>
            <small>{when(h.at)} · {person(h.assigneeId)} · Deadline {when(h.expiresAt)}</small>
            {h.note && <p>Internal note · {h.note}</p>}
            <small>Reservation {h.reservationId}</small>
            {bookings && <Link href={"/workspaces/social-bookings?id="+h.reservationId}
              onClick={e=>{if(!canLeave())e.preventDefault();}}>View booking</Link>}
          </article>)}
          {detail.nextBefore && <button disabled={locked} onClick={()=>void run(async(api,opt)=>{
            const more=await api.getSocialSession(row.id,{before:detail.nextBefore!},opt);
            if(opt.signal.aborted)return;
            if(more.summary.version!==row.version){await read(api,opt,row.id,false);report("Session changed. Check the latest entries.");return;}
            view({...more,timeline:[...detail.timeline,...more.timeline]});
          })}>Older holds</button>}
        </Panel>
      </>}
    </div>
  </main>;
}
