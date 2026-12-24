"use client";
import { useTaskShortcut } from "../navigation/workflows";
import { TaskDialog } from "@businessos/ui-web";
import { InventoryBarcodeLookup } from "./barcode-lookup";
import { InventoryTabs } from "./tabs";

import { NavigationContext, useNavigationGuard } from "../navigation/context";
import { WorkspaceHeader, monitorPath, StepLink } from "../navigation/workflows";
import { Panel, DataTable, EmptyState } from "@businessos/ui-web";

import Link from "next/link";
import { useContext, useCallback, useEffect, useRef, useState } from "react";
import { ApiError, BusinessOSApiClient } from "@businessos/api-client";
import type { BranchView, BranchChildView, StockBalance, StockBalancePage, StockMovement, StockMovementPage,
  StockMovementInput, StockAdjustmentInput, ProductPage, ProductDetail } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./inventory.module.css";

type Access = { workspaceContextVersion: number; csrfToken: string };
type Context = { access: Access; branches: BranchView[]; name: string; active: boolean; elevated: boolean };
type Pending = { input: StockMovementInput | StockAdjustmentInput; key: string };
const api = () => new BusinessOSApiClient(window.location.origin, () => "");
const labels = { RECEIPT:"Receive stock", OPENING:"Record opening", ISSUE:"Issue stock", ADJUSTMENT:"Correct entry" } as const;

async function pages<T>(fetch: (cursor?: string) => Promise<{ items:T[]; nextCursor:string|null }>) {
  const items:T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetch(cursor);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

type CountMovementLink={branch:string;location:string;variant:string;reference:string};

export function Inventory({reservations=false,adjustments=false,movement,initialVariant}: {
  initialVariant?:{variant:string;revision:number} | undefined;
  reservations?:boolean;adjustments?:boolean;movement?:CountMovementLink;
}) {
  const linked=useRef(movement);
  const requested=useRef(initialVariant);
  const navigation=useContext(NavigationContext);
  const [context,setContext] = useState<Context>();
  const [branch,setBranch] = useState<BranchView>();
  const [locations,setLocations] = useState<BranchChildView[]>([]);
  const [location,setLocation] = useState("");
  const [drawer,setDrawer]=useState(false);
  const [journal,setJournal]=useState(!!movement);
  const [search,setSearch]=useState("");
  const [sku,setSku] = useState("");
  const [products,setProducts] = useState<ProductPage>();
  const [product,setProduct] = useState<ProductDetail>();
  const [balances,setBalances] = useState<StockBalancePage>();
  const [history,setHistory] = useState<StockMovementPage>();
  const [balance,setBalance] = useState<StockBalance>();
  const [action,setAction] = useState<keyof typeof labels>("RECEIPT");
  const [original,setOriginal] = useState<StockMovement>();
  const [quantity,setQuantity] = useState("");
  const [reference,setReference] = useState("");
  const [pending,setPending] = useState<Pending>();
  const [receipt,setReceipt] = useState<StockMovement>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(true);
  const [stale,setStale] = useState(false);
  const [offline,setOffline] = useState(false);
  const generation = useRef(0);
  const notice = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const clear = useCallback(() => {
    setBalances(undefined); setHistory(undefined); setBalance(undefined); setReceipt(undefined);
    setPending(undefined); setAction("RECEIPT"); setOriginal(undefined); setReference(""); setQuantity("");
    setProduct(undefined); setProducts(undefined); setSku(""); setStale(false);
  },[]);

  const run = useCallback(async (work:(current:()=>boolean)=>Promise<void>) => {
    const id=++generation.current;
    const current=()=>generation.current===id;
    setBusy(true); setError("");
    try { await work(current); }
    catch (cause) {
      if (!current()) return;
      let message = "Could not confirm the request. Check your connection and try again.";
      if (cause instanceof ApiError) {
        message = cause.envelope.message;
        if ([401,403,404].includes(cause.status) || cause.envelope.code==="VERSION_CONFLICT") {
          setDrawer(false);setSearch("");clear(); setContext(undefined); setLocations([]); setBranch(undefined); setLocation("");
          message = cause.status===401 ? "Sign in again to view stock." : "Inventory access changed. Reopen your workspace.";
        } else if (cause.status===409) setStale(true);
        if (cause.status===429) message="Too many requests. Wait a moment and try again.";
      }
      setError(message);
      requestAnimationFrame(()=>notice.current?.focus());
    } finally { if (current()) setBusy(false); }
  },[clear]);

  const loadBranch = useCallback(async (access:Access, selected:BranchView, current:()=>boolean, preferred?:string) => {
    const list=await pages<BranchChildView>(cursor=>api().listBranchChildren(selected.id,"locations",{cursor},access));
    if (!current()) return;
    setLocations(list); setBranch(selected);
    setLocation(list.find(l=>l.id===preferred)?.id ?? list.find(l=>l.id===selected.primaryLocationId)?.id ?? "");
  },[]);

  const open = useCallback(()=>run(async current=>{
    setDrawer(false);setSearch("");clear(); setContext(undefined); setLocation(""); setLocations([]); setBranch(undefined);
    const client=api();
    const [workspaces,session]=await Promise.all([client.listWorkspaces({}),client.getOwnerSession()]);
    if (!current()) return;
    if (!workspaces.activeContext || session.state!=="ACTIVE") { setError("Sign in and select a workspace to view inventory."); return; }
    const access={workspaceContextVersion:workspaces.activeContext.contextVersion,csrfToken:session.csrfToken};
    const [summary,all,catalog]=await Promise.all([client.getCurrentWorkspace(access),
      pages<BranchView>(cursor=>client.listBranchSettings({cursor},access)),client.listCatalogProducts({limit:1},access)]);
    if (!current()) return;
    if (summary.membership.kind!=="OWNER") { setError("Owner access is required."); return; }
    const branches=all.filter(b=>b.status==="ACTIVE");
    setContext({access,branches,name:summary.tenant.displayName,active:summary.tenant.status==="ACTIVE",elevated:catalog.canEdit});
    const first=branches.find(b=>b.id===linked.current?.branch) ?? branches.find(b=>b.isDefault) ?? branches[0];
    if (first) await loadBranch(access,first,current,linked.current?.location);
  }),[clear,loadBranch,run]);

  useEffect(()=>{
    const update=()=>{ requested.current=undefined; linked.current=undefined; void open(); };
    const network=()=>setOffline(!navigator.onLine);
    const channel=typeof BroadcastChannel==="undefined" ? undefined : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",update);
    window.addEventListener("online",network); window.addEventListener("offline",network);
    network(); void open();
    return ()=>{ generation.current++; channel?.close(); window.removeEventListener("online",network); window.removeEventListener("offline",network); };
  },[open]);

  const refresh = useCallback(async (current:()=>boolean,variantId?:string) => {
    if (!context || !branch || !location) return;
    const scope={branchId:branch.id,locationId:location}, options=context.access;
    setStale(true);
    const entry=linked.current;
    const reference=entry?.branch===branch.id && entry.location===location && !variantId?entry.reference:undefined;
    if (requested.current && requested.current.revision!==options.workspaceContextVersion) {
      requested.current=undefined;
      setError("Workspace changed. Select a SKU in the current workspace.");
    }
    const selected=variantId??(reference?entry?.variant:requested.current?.variant);
    const [grid,journal,selection]=await Promise.all([
      api().listStockBalances({...scope,limit:10},options),
      api().listStockMovements({...scope,variantId:selected,reference,limit:10},options),
      selected ? api().listStockBalances({...scope,variantId:selected},options) : undefined,
    ]);
    if (!current()) return;
    setBalances(grid); setHistory(journal); setBalance(selection?.items[0]); setStale(false);
  },[branch,context,location]);

  useEffect(()=>{ if (location) void run(current=>refresh(current)); },[location,refresh,run]);

  const select=(id?:string,correction?:StockMovement)=>void run(async current=>{
    requested.current=undefined; linked.current=undefined; setAction(correction?"ADJUSTMENT":"RECEIPT"); setOriginal(correction); setBalance(undefined);
    setQuantity(""); setReference(""); setReceipt(undefined); setHistory(undefined);
    await refresh(current,id);
    if (current() && id) requestAnimationFrame(()=>heading.current?.focus());
  });

  const post=(command:Pending)=>void run(async current=>{
    if (!context) return;
    const options={...context.access,idempotencyKey:command.key};
    setPending(command);
    let result:StockMovement;
    try {
      result="reversesId" in command.input ? await api().postStockAdjustment(command.input,options)
        : await api().postStockMovement(command.input,options);
    } catch (cause) {
      if (current() && cause instanceof ApiError && cause.status<500) setPending(undefined);
      throw cause;
    }
    if (!current()) return;
    setPending(undefined); setReceipt(result); setReference(""); setQuantity(""); setOriginal(undefined); setAction("RECEIPT");
    await refresh(current,result.variantId);
  });

  const locationName=locations.find(l=>l.id===location)?.name;
  const disabled=busy || !!pending;
  useNavigationGuard(() => (!pending && !reference && !quantity) ||
    window.confirm(pending ? "Leave before the posting is confirmed? Check history before retrying." : "Discard unsaved stock changes?"));
  const monitored=navigation?.monitor?.items.some(l=>l.branchId===branch?.id && l.locationId===location);
  const target=balance?.sku+" at "+branch?.name+" / "+locationName;
  const canPost=context?.active && context.elevated && balance && balance.version!==null && !offline && !disabled && !stale;

  useTaskShortcut("#receive", !!location && !disabled, ()=>setDrawer(true));
  useTaskShortcut("#journal", !!context, ()=>setJournal(true));
  const matches = (value:string) => value.toLowerCase().includes(search.toLowerCase().trim());
  const refreshButton = location && <button type="button" disabled={busy} onClick={()=>void run(current=>refresh(current,balance?.variantId))}>Refresh stock</button>;
  const feedback = <>
    <p role="alert" ref={notice} tabIndex={-1} className={styles.notice}>{error}</p>
    <div role="status" className={styles.notice}>{busy?"Updating stock view...":offline?"Offline. Posting is unavailable.":stale?"Stock view is stale. Refresh before posting.":""}</div>
  </>;
  return <main className={styles.page} aria-labelledby="inventory-title">
    <WorkspaceHeader title="Inventory" titleId="inventory-title">
      {context && !drawer && refreshButton}
      {context && <button data-variant="primary" disabled={!location||busy} onClick={()=>setDrawer(true)}>{pending?"Check posting":"Receive stock"}</button>}
    </WorkspaceHeader>
    <InventoryTabs history={journal} change={value=>{setSearch("");setJournal(value);}}/>
    {!drawer && feedback}
    {!context && !busy && <button type="button" onClick={()=>void open()}>Retry access</button>}
    {context && <div className={styles.details}>
          <Panel className={styles.scope} aria-label="Inventory location">
            <label>Branch<select value={branch?.id ?? ""} disabled={disabled} onChange={e=>{
              const selected=context.branches.find(b=>b.id===e.target.value);
              if (selected) { clear(); setLocation(""); setLocations([]); void run(current=>loadBranch(context.access,selected,current)); }
            }}>{context.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>Location<select value={location} disabled={disabled} onChange={e=>{clear();setLocation(e.target.value);}}>
              <option value="" disabled>Choose location</option>
              {locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          {!busy && !locations.length && <p>No eligible location. Review branch settings in Workspaces.</p>}
            {balances && <small>Checked {new Date(balances.checkedAt).toLocaleString()}</small>}
          </Panel>
      <div className={styles.details}>
        {balance && !drawer && <section className={styles.subject}><strong>{balance.sku} / {balance.unit}</strong>
          Available {balance.available ?? "Unknown"}
          {monitored && !stale && !disabled && <StepLink href={monitorPath(balance.branchId,balance.locationId,
            context.access.workspaceContextVersion,balance.status==="MISMATCH"?"DRIFT":"SETTINGS",balance.variantId)}>
            {balance.status==="MISMATCH"?"Review discrepancy":"Review reorder point"}</StepLink>}
          <button type="button" onClick={()=>setDrawer(true)}>Record movement</button></section>}
        {!journal && balances && <div className={styles.summary}>
          <div>Stock items on page<strong>{balances.items.length}</strong></div>
          <div>Available to sell<strong>{balances.items.filter(b=>Number(b.available)>0).length} SKUs</strong></div>
          <div>No available stock<strong>{balances.items.filter(b=>b.available!==null && Number(b.available)===0).length} SKUs</strong></div>
        </div>}
        <label className={local.row}>Search this page<input type="search" value={search} onChange={e=>setSearch(e.target.value)}
          placeholder={journal?"Search SKU or reference":"Search SKU or unit"}/></label>
        {!journal && <Panel className={styles.panel} aria-labelledby="balances">
          <div className={styles.actions}><h2 id="balances">Stock balances</h2></div>
          {branch && location && locationName && balances && !drawer && <InventoryBarcodeLookup
            key={[context.access.workspaceContextVersion,branch.id,location,balances.checkedAt,disabled,offline,stale].join(":")}
            client={api} workspaceContextVersion={context.access.workspaceContextVersion}
            branchId={branch.id} locationId={location} site={branch.name+" / "+locationName}
            disabled={disabled || stale || offline} onAccessChange={()=>void open()} />}
          {balances && !!balances.items.length && !balances.items.some(b=>matches(b.sku+" "+b.unit)) && <p role="status">No matching SKUs on this page.</p>}
          {balances && <>
            {!balances.items.length ? <EmptyState title="No stock recorded here.">Find a SKU to receive stock.</EmptyState> :
              <DataTable label="Balances by SKU" rows={balances.items.filter(b=>matches(b.sku+" "+b.unit))} rowKey={b=>b.variantId}
                columns={[
                  {name:"SKU",render:b=><><button type="button" data-variant="ghost" disabled={disabled}
                    onClick={()=>select(b.variantId)}>{b.sku}</button> {b.unit}</>},
                  {name:"On hand",numeric:true,render:b=>b.onHand ?? "Unknown"},
                  {name:"Reserved",numeric:true,render:b=>b.reserved ?? "Unknown"},
                  ...(reservations ? [{name:adjustments?"Unavailable":"Allocated",numeric:true,render:(b:StockBalance)=>b.allocated ?? "Unknown"}] : []),
                  {name:"Available",numeric:true,render:b=><strong>{b.available ?? "Needs review"}</strong>},
                ]}/>}
            {balances.nextCursor && branch && <button type="button" disabled={disabled} onClick={()=>void run(async current=>{
              const page=await api().listStockBalances({branchId:branch.id,locationId:location,limit:10,cursor:balances.nextCursor!},context.access);
              if (current()) setBalances(page);
            })}>Next balances</button>}
          </>}
        </Panel>}
        {journal && <Panel className={styles.panel} aria-labelledby="journal">
          <h2 id="journal">Movement history{balance ? " / "+balance.sku : ""}</h2>
          {balance && <button type="button" disabled={disabled} onClick={()=>select()}>All SKUs</button>}
          {history && !!history.items.length && !history.items.some(m=>matches(m.sku+" "+m.reference)) && <p role="status">No matching entries on this page.</p>}
          {history && !history.items.length && <p>No movements yet.</p>}
          <ol className={styles.list}>{history?.items.filter(m=>matches(m.sku+" "+m.reference)).map(m=><li key={m.id}>
            <div><strong>{m.sku} / {m.reference}</strong>
              <p>{m.reference.startsWith("GRN/")?"Goods receipt":m.reference.startsWith("COUNT/")?"Count correction":m.reference.startsWith("TRF/")?(m.operation==="ISSUE"?"Transfer out":"Transfer in"):m.operation.toLowerCase()} {m.signedQuantity} {m.unit} / Balance {m.quantityAfter}</p>
              <details><summary>Entry details</summary>
                <p>{new Date(m.postedAt).toLocaleString()} / {m.sourceType}</p><p>{m.id}</p>
                {m.reversesId && <p>Corrects {m.reversesId}</p>}
              </details>
            </div>
            {m.sourceType==="MANUAL" && !m.reference.startsWith("GRN/") && !m.reference.startsWith("TRF/") && !m.reference.startsWith("COUNT/") && !m.reversesId && !history.items.some(other=>other.reversesId===m.id) &&
              (adjustments ? <Link href={"/workspaces/inventory/adjustments?variantId="+m.variantId+"&locationId="+m.locationId+
                (m.reference.startsWith("ADJ/")?"&requestId="+m.reference.slice(4).toLowerCase():"&movementId="+m.id)}>{m.reference.startsWith("ADJ/")?"View adjustment":"Request correction"}</Link>
                : <button type="button" disabled={disabled || stale || !context.elevated} onClick={()=>{setDrawer(true);select(m.variantId,m);}}>Correct entry</button>)}
          </li>)}</ol>
          {history?.nextCursor && branch && <button type="button" disabled={disabled} onClick={()=>void run(async current=>{
            const page=await api().listStockMovements({branchId:branch.id,locationId:location,variantId:balance?.variantId,limit:10,cursor:history.nextCursor!},context.access);
            if (current()) setHistory(page);
          })}>Older entries</button>}
        </Panel>}
      </div>
      {drawer && <TaskDialog title={labels[action]} drawer busy={busy} onDismiss={()=>setDrawer(false)}>
      {feedback}
      <div className={styles.actions}><strong>{branch?.name} / {locationName}</strong>{refreshButton}</div>
      <Panel className={styles.panel} aria-labelledby="stock-action">
        <h2 id="stock-action" tabIndex={-1} ref={heading}>{balance?"Stock details":"Find an item"}</h2>
        {!context.active && <p>Activate this workspace before posting stock.</p>}
        {!context.elevated && <p><Link href="/account">Verify with a passkey</Link> to post stock.</p>}
        <details open={!balance} key={balance?.variantId ?? "lookup"}><summary>{balance ? "Choose another product" : "Find stock by SKU"}</summary>
        <form className={styles.form} onSubmit={e=>{
          e.preventDefault();
          void run(async current=>{
            const page=await api().listCatalogProducts({q:sku.trim()||undefined,status:"ACTIVE"},context.access);
            if (current()) { setProducts(page); setProduct(undefined); }
          });
        }}>
          <label>Find a product or SKU<input value={sku} disabled={disabled || !location} onChange={e=>setSku(e.target.value)} /></label>
          <button disabled={disabled || !location}>Search</button>
        </form>
        {products && !products.items.length && <p>No active products match. Try another SKU.</p>}
        {products && <ul className={styles.list}>{products.items.map(p=><li key={p.id}>
          <button disabled={disabled} type="button" onClick={()=>void run(async current=>{
            const detail=await api().getCatalogProduct(p.id,context.access);
            if(current()) setProduct(detail);
          })}>{p.name}</button></li>)}</ul>}
        {products?.nextCursor && <button type="button" disabled={disabled} onClick={()=>void run(async current=>{
          const next=await api().listCatalogProducts({q:sku.trim()||undefined,status:"ACTIVE",cursor:products.nextCursor!},context.access);
          if (current()) { setProducts(next); setProduct(undefined); }
        })}>More products</button>}
        {product && <div className={local.row}>{product.variants.filter(v=>v.status==="ACTIVE").map(v=>
          <button type="button" key={v.id} disabled={disabled} onClick={()=>select(v.id)}>{v.sku} / {v.label}</button>)}</div>}
        </details>
        {receipt && <div role="status"><strong>Stock posted / {receipt.reference}</strong>
          <p>Balance at posting {receipt.quantityAfter} {receipt.unit}</p><p>{receipt.id}</p><button onClick={()=>{setDrawer(false);setJournal(true);}}>View history</button></div>}
        {pending && !busy && <div><p>Posting is unconfirmed. Retry the same request or check the history.</p>
          <button type="button" disabled={offline} onClick={()=>post(pending)}>Retry posting</button></div>}
        {balance && <>
          <div className={local.position}>
            <strong>{target}</strong>
            <span>Available</span><b>{balance.status==="MISMATCH"?"Needs review":balance.available+" "+balance.unit}</b>
          </div>
          {monitored && !stale && !disabled && <StepLink href={monitorPath(balance.branchId,balance.locationId,
            context.access.workspaceContextVersion,balance.status==="MISMATCH"?"DRIFT":"SETTINGS",balance.variantId)}>
            {balance.status==="MISMATCH"?"Review discrepancy":"Review reorder point"}
          </StepLink>}
          {balance.status==="MISMATCH" ? <div role="alert"><strong>Stock needs review</strong>
            <p>Journal {balance.journalTotal ?? "missing"} / Recorded {balance.onHand ?? "missing"}. Contact support with the SKU and location.</p>
          </div> : <>
            <p>Available {balance.available} {balance.unit} / Reserved {balance.reserved} {balance.unit}{reservations && (adjustments?" / Unavailable ":" / Allocated ")+balance.allocated+" "+balance.unit}</p>
            <form className={styles.form} onSubmit={e=>{
              e.preventDefault();
              if (!canPost || balance.version===null) return;
              const base={branchId:balance.branchId,locationId:balance.locationId,variantId:balance.variantId,
                expectedVersion:balance.version,reference:reference.trim().toUpperCase()};
              const change=original ? (original.signedQuantity.startsWith("-")?"+"+original.signedQuantity.slice(1):"-"+original.signedQuantity)
                : (action==="ISSUE"?"-":"+")+quantity;
              if(!window.confirm(labels[action]+" for "+target+"? "+change+" "+balance.unit+" / "+base.reference)) return;
              const input=action==="ADJUSTMENT" ? {...base,reversesId:original!.id,reasonCode:"ENTRY_ERROR" as const}
                : {...base,operation:action,quantity};
              post({input,key:crypto.randomUUID()});
            }}>
              {original ? <p>Reverse the entire {original.signedQuantity} {original.unit} entry for {original.reference}. The original stays in history.</p> : <>
                <label>Action<select value={action} disabled={disabled} onChange={e=>setAction(e.target.value as keyof typeof labels)}>
                  <option value="RECEIPT">Receive stock</option><option value="ISSUE">Issue stock</option>
                  {balance.version===0 && <option value="OPENING">Record opening</option>}
                </select></label>
                <label>Quantity ({balance.unit})<input required inputMode="decimal" value={quantity} maxLength={25}
                  disabled={disabled} onChange={e=>setQuantity(e.target.value)} /></label>
                <p>Use up to {balance.scale} decimal places.</p>
              </>}
              <label>Document line reference<input required maxLength={64} value={reference} disabled={disabled} onChange={e=>setReference(e.target.value)} /></label>
              <div className={local.row}><button data-variant="primary" disabled={!canPost}>Confirm {labels[action].toLowerCase()}</button>
                <button type="button" disabled={disabled} onClick={()=>{setDrawer(false);select();}}>Cancel</button></div>
            </form>
          </>}
        </>}
      </Panel></TaskDialog>}
    </div>}
  </main>;
}
