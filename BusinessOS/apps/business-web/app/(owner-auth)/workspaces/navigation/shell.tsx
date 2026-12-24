"use client";

import { TaskDialog } from "@businessos/ui-web";
import { BusinessOSApiClient } from "@businessos/api-client";
import type { WorkspacePage, WorkspaceSummary } from "@businessos/api-contracts";
import { monitorPath } from "./workflows";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import mark from "../../sign-in/businessos-mark.svg";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { NavigationContext, useScope } from "./context";
import { currentPage, groups } from "./map";
import type { Destination, Flags, PageId } from "./map";
import css from "./shell.module.css";

const icons: IconName[] = ["workspace", "sales", "box", "wallet", "people", "chart", "settings"];
const childIcons: Record<PageId,IconName> = {
  home:"workspace", products:"box", categories:"tags", inventory:"layers", holds:"hold", counts:"checklist",
  adjustments:"settings", transfers:"truck", monitor:"pulse", social:"pulse", bookings:"receipt", quotations:"receipt", enquiries:"receipt", customers:"people", suppliers:"building", purchases:"receipt", receipts:"truck", bills:"receipt", team:"people", roles:"shield", profile:"building",
  branches:"location", audit:"history", privacy:"lock", onboarding:"checklist", imports:"upload",
};

function WorkspaceChoices({ current, guard }: { current: WorkspaceSummary; guard: () => boolean }) {
  const [choices,setChoices]=useState<WorkspacePage>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    const api=new BusinessOSApiClient(window.location.origin,()=>"");
    void api.listWorkspaces({}, {signal:controller.signal}).then(page=>{
      if (controller.signal.aborted) return;
      if (page.activeContext?.membershipId === current.membership.id && page.contextVersion===current.contextVersion) setChoices(page);
      else setError("Workspace changed. Refresh your workspaces.");
    }).catch(()=>{ if (!controller.signal.aborted) setError("Open Manage workspaces to retry."); });
    return ()=>controller.abort();
  },[current]);
  async function choose(membershipId:string) {
    if(!choices || busy || !guard()) return;
    setBusy(true);
    try {
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const session=await api.getOwnerSession({});
      if (session.state!=="ACTIVE") throw new Error("Session unavailable");
      await api.selectWorkspace({membershipId},{csrfToken:session.csrfToken,ifMatch:'"'+choices.contextVersion+'"'});
      if (typeof BroadcastChannel!=="undefined") {
        const channel=new BroadcastChannel("businessos-workspace-context");
        channel.postMessage("workspace changed");channel.close();
      }
      window.location.assign("/workspaces");
    } catch {
      setError("Switch unconfirmed. Refresh your workspaces to check access.");
      setBusy(false);
    }
  }
  if (error) return <p role="alert">{error}</p>;
  if (!choices) return <span role="status">Loading workspaces...</span>;
  return <>{choices.items.map(item=><button className={css.choice} key={item.membershipId} type="button"
    disabled={busy || !item.canSwitch || item.membershipId===current.membership.id} onClick={()=>void choose(item.membershipId)}>
    <Icon name="building" size={16}/>{item.displayName}{item.membershipId===current.membership.id && " (current)"}
  </button>)}</>;
}

function Alerts({ workspace, locations, leave }: {
  workspace: WorkspaceSummary; locations: NonNullable<ReturnType<typeof useScope>["monitor"]>;
  leave: (event: { preventDefault(): void }) => void;
}) {
  const [index, setIndex] = useState(0);
  const location = locations.items[index];
  const [items, setItems] = useState<{ sku: string; href: string }[] | null>();
  useEffect(() => {
    if (!location) return;
    const api = new BusinessOSApiClient(window.location.origin, () => "");
    const { branchId, locationId } = location;
    const controller = new AbortController();
    const options = { workspaceContextVersion: workspace.contextVersion, signal: controller.signal };
    void api.listStockMonitor({ branchId, locationId, view: "LOW", limit: 10 }, options).then(page => {
      if (!options.signal.aborted) setItems(page.items.map(item => ({ sku: item.sku,
        href: monitorPath(branchId, locationId, workspace.contextVersion, "LOW") })));
    }).catch(() => { if (!options.signal.aborted) setItems(null); });
    return () => controller.abort();
  }, [location, workspace]);
  return <>
    <label>Stock location<select value={index} onChange={e=>{setItems(undefined);setIndex(Number(e.target.value));}}>
      {locations.items.map((l,i)=><option key={l.locationId} value={i}>{l.label}</option>)}
    </select></label>
    <p>Latest low-stock alerts</p>
    {(!locations.accepting || locations.exhausted) && <p role="alert">Monitoring paused. Results may be stale.</p>}
    {items?.length ? items.map(({sku,href},i)=><Link className={css.item} key={i} href={href} onNavigate={leave}>
      <Icon name="pulse"/>{sku} is low on stock <Icon name="right"/></Link>) :
      <p role="status">{items === null ? "Alerts unavailable." : items ? "No low stock alerts here." : "Checking stock..."}</p>}
    <Link href="/workspaces/inventory/monitor" onNavigate={leave}>View stock monitoring</Link>
  </>;
}

export function WorkspaceShell({ flags, children }: { flags: Flags; children: ReactNode }) {
  const path = usePathname();
  const scope = useScope(path, flags);
  const { workspace, allowed, guard } = scope;
  const current = currentPage(path);
  const index = groups.findIndex(g => current && g.children.includes(current));
  const [expanded, setExpanded] = useState<number[]>([0,1]);
  const [notifications, showNotifications] = useState(false);
  const [menu, setMenu] = useState("");
  const create = ([
    ["products","Product","/workspaces/products#new"], ["inventory","Receive stock","/workspaces/inventory#receive"],
    ["team","Add employee","/workspaces/team#new"], ["imports","Upload spreadsheet","/workspaces/imports"],
  ] as const).filter(([id]) => allowed.has(id));
  const [rail, setRail] = useState(false);
  const [query, setQuery] = useState("");
  const drawer = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLDialogElement>(null);
  const term = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    drawer.current?.close();
    search.current?.close();
    setQuery(""); setMenu(""); showNotifications(false);
  }, [path, workspace?.tenant.id, workspace?.membership.id]);

  useEffect(() => { setExpanded(index===0 ? [0,1] : [index]); }, [index]);
  function find() {
    setMenu(""); setQuery(""); search.current?.showModal(); term.current?.focus();
  }
  useEffect(() => {
    const close = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest("[data-shell-menu]"))) setMenu("");
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape" && menu) {
        document.querySelector<HTMLButtonElement>('[data-shell-menu="'+menu+'"] > button')?.focus();
        setMenu("");
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="k" && !document.querySelector("dialog[open]") &&
          !(e.target instanceof Element && e.target.closest("input,textarea,[contenteditable]"))) {
        e.preventDefault(); find();
      }
    };
    document.addEventListener("keydown",keys);
    document.addEventListener("pointerdown",close);
    document.addEventListener("focusin",close);
    return () => {
      document.removeEventListener("keydown",keys);
      document.removeEventListener("pointerdown",close);
      document.removeEventListener("focusin",close);
    };
  }, [menu]);
  function popup(id:string,label:string,trigger:ReactNode,content:ReactNode) {
    return <div data-shell-menu={id} className={css.popup}>
      <button type="button" aria-label={label} aria-expanded={menu===id} onClick={()=>setMenu(menu===id?"":id)}>{trigger}</button>
      {menu===id && <div className={css.flyout}>{content}</div>}
    </div>;
  }

  useEffect(() => {
    const media = window.matchMedia("(min-width: 80rem)");
    const close = () => drawer.current?.close();
    media.addEventListener("change", close);
    return () => media.removeEventListener("change", close);
  }, []);

  useEffect(() => {
    bar.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [path, rail, allowed.has(current?.id ?? "home")]);

  function leave(event: { preventDefault(): void }) {
    if (guard.current && !guard.current()) { event.preventDefault(); return; }
    setMenu(""); showNotifications(false);
    search.current?.close();
    drawer.current?.close();
  }
  function startTask(event: { preventDefault(): void }, href:string) {
    if (href.split("#")[0] !== path || !href.includes("#")) {leave(event);return;}
    event.preventDefault();
    if (current?.id !== "products" && guard.current && !guard.current()) return;
    setMenu(""); search.current?.close();
    window.location.hash = href.split("#")[1]!;
  }
  function visible(d: Destination) {
    return !d.id || allowed.has(d.id);
  }
  function destinationLabel(d: Destination) {
    return d.id === "onboarding" && workspace?.tenant.status === "ACTIVE" ? "Activation record" : d.label;
  }

  function item(d: Destination, searching = false) {
    const selected = current === d;
    if (!d.href) return <span key={d.label} className={css.item} aria-disabled="true">
      <Icon name="layers" size={16}/><span>{d.label}</span><small>Planned</small></span>;
    return <Link key={d.href} href={d.href} className={css.item} prefetch={false}
      aria-current={selected && !searching ? "page" : undefined} onNavigate={leave}>
      <Icon name={d.id ? childIcons[d.id] : "layers"} size={16}/><span>{destinationLabel(d)}</span>{searching && <Icon name="right" size={16} />}</Link>;
  }

  function sidebar(mobile: boolean) {
    const compact = rail && !mobile;
    return <>
      <div className={css.brand}>
        <Link href="/workspaces" aria-label="Amibey BusinessOS home" onNavigate={leave}>
          <Image src={mark} width={39} height={34} alt="" unoptimized />
          {!compact && <span>Amibey<small>BusinessOS</small></span>}
        </Link>
        {!mobile && !compact && <button className={css.icon} aria-label="Collapse sidebar" onClick={()=>setRail(true)}><Icon name="panel" size={16}/></button>}
        {mobile && <button className={css.icon} aria-label="Close navigation" onClick={() => drawer.current?.close()}><Icon name="close" /></button>}
      </div>
      {scope.failed ? <button className={css.retry} onClick={scope.retry}>Retry navigation</button> :
        <div className={css.business}>
          <Link className={css.switcher} href="/workspaces#workspace-list" onNavigate={leave}
            title={workspace?.tenant.displayName} aria-label={"Switch workspace" + (workspace ? ", " + workspace.tenant.displayName : "")}>
            <Icon name="building"/>{!compact && <span>{workspace?.tenant.displayName ?? "Workspaces"}<small>{workspace?.tenant.status==="DRAFT"?"Draft workspace":"Manage workspaces"}</small></span>}
          </Link>
          {!compact && popup(mobile?"mobile-switch":"switch","Workspace menu",<Icon name="down" size={16}/>,<>
            <strong>Switch workspace</strong>
            {workspace && <WorkspaceChoices key={workspace.membership.id} current={workspace} guard={()=>guard.current?.() ?? true}/>}
            <Link href="/workspaces#workspace-list" onNavigate={leave}>Manage workspaces</Link>
            <Link href="/workspaces#new-workspace" onNavigate={leave}>Create workspace</Link>
          </>)}
        </div>}
      <nav className={css.menu} aria-label="Business navigation" ref={mobile ? undefined : bar}>
        {groups.map((group, i) => {
          const shown = expanded.includes(i) && !compact;
          const id = (mobile ? "drawer-" : "side-") + i;
          const entries = group.children.filter(visible);
          const planned = entries.every(d => !d.href);
          return <div key={group.name}>
            <button className={css.parent} aria-label={group.name} aria-description={planned ? "Planned features" : undefined} aria-expanded={shown} aria-controls={id}
              title={compact ? group.name : undefined} data-current={index === i}
              onClick={() => { if (compact) setRail(false); setExpanded(prev => shown ? prev.filter(v=>v!==i) : [...prev,i]); }}>
              <Icon name={icons[i]!} />
              {!compact && <><span>{group.name}</span>{planned && !shown
                ? <span className={css.planned}>Planned</span> : null}
                <Icon name={shown ? "down" : "right"} size={16} /></>}
            </button>
            <div className={css.children} id={id} hidden={!shown}>{shown && entries.map(d => item(d))}</div>
          </div>;
        })}
        {!compact && <Link className={css.item} href="/account" onNavigate={leave}><Icon name="settings" size={16}/>Settings</Link>}
      </nav>
      <div className={css.plan} title="Subscription plan unavailable">
        <Icon name="card" />{!compact && <div>Subscription plan<small>Plan details unavailable</small></div>}
      </div>
    </>;
  }
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = groups.map(group => ({ ...group, children: group.children.filter(d => visible(d) &&
    words.every(word => [group.name, destinationLabel(d), d.label, d.keywords].join(" ").toLowerCase().includes(word))) }))
    .filter(g => g.children.length > 0);

  return <NavigationContext.Provider value={scope}>
    <div className={css.frame} data-rail={rail}>
      <a className={css.skip} href="#workspace-content">Skip to content</a>
      <aside className={css.side}>{sidebar(false)}</aside>
      <dialog className={css.drawer} ref={drawer} aria-label="Workspace navigation"
        onClick={e => { if (e.target === e.currentTarget) drawer.current?.close(); }}>
        <div>{sidebar(true)}</div>
      </dialog>
      <header className={css.top}>
        <span className={css.managerBrand}><Image src={mark} width={34} height={30} alt="" unoptimized/>AMIBEY <small>BusinessOS</small></span>
        {rail && <button className={css.toggle} aria-label="Expand sidebar" onClick={() => setRail(false)}><Icon name="panel"/></button>}
        <button className={css.mobile} aria-label="Open navigation" onClick={() => drawer.current?.showModal()}>
          <Icon name="menu" /></button>
        <div className={css.trail}>
          {index >= 0 && <><span>{groups[index]?.name}</span><Icon name="right" size={16} /></>}
          <strong>{path === "/workspaces/imports/commit" ? "Review import" : current && destinationLabel(current)}</strong>
        </div>
        <button className={css.find} aria-label="Find a page" aria-keyshortcuts="Control+k Meta+k" onClick={find}>
          <Icon name="search" size={18} /><span>Search anything...</span><kbd>Ctrl K</kbd></button>
        {scope.monitor && allowed.has("monitor") && popup("branch","Branch stock views",<>
          <Icon name="location" size={16}/><span>All branches</span><Icon name="down" size={14}/></>,<>
          <strong>View branch stock alerts</strong>
          {scope.monitor.items.map(l=><Link key={l.locationId} onNavigate={leave}
            href={monitorPath(l.branchId,l.locationId,workspace!.contextVersion,"LOW")}>{l.label}</Link>)}
          {allowed.has("branches") && <Link href="/workspaces/branches" onNavigate={leave}>Manage branches</Link>}
        </>)}
        {create.length>0 && popup("create","Create",<><Icon name="plus" size={18}/><span>Create</span><Icon name="down" size={14}/></>,
          create.map(([id,label,href])=><Link key={id} href={href} onNavigate={event=>startTask(event,href)}><Icon name={childIcons[id]} size={16}/>{label}</Link>))}
        {scope.monitor && allowed.has("monitor") && <button className={css.notify} onClick={()=>showNotifications(true)} aria-label="Notifications"><Icon name="bell"/></button>}
        {popup("account","Your account",<><span className={css.account}><Icon name="account" size={18}/></span><Icon name="down" size={14}/></>,<>
          {workspace && <strong>{workspace.membership.kind==="OWNER"?"Business owner":"Workspace member"}</strong>}
          <Link href="/account" onNavigate={leave}><Icon name="shield" size={16}/>Account &amp; security</Link>
          <Link href="/workspaces#workspace-list" onNavigate={leave}><Icon name="workspace" size={16}/>My workspaces</Link>
          <Link href="/account#account-sign-out" onNavigate={leave}>Sign-out options</Link>
        </>)}
      </header>
      {notifications && workspace && scope.monitor && allowed.has("monitor") &&
        <TaskDialog drawer title="Notifications" onDismiss={()=>showNotifications(false)}>
          <Alerts workspace={workspace} locations={scope.monitor} leave={leave}/>
        </TaskDialog>}
      <dialog className={css.search} aria-label="Find a page" ref={search} onClose={() => setQuery("")}>
        <div className={css.searchBox}><Icon name="search" />
          <input ref={term} type="search" aria-label="Search pages" placeholder="Search pages or tasks" value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={e => { if (e.key === "Enter") search.current?.querySelector("a")?.click(); }} />
          <button className={css.icon} aria-label="Close search" onClick={() => search.current?.close()}><Icon name="close" /></button>
        </div>
        <div className={css.results}>
          {!query && create.length>0 && <section><h2>Quick actions</h2>{create.map(([id,label,href])=>
            <Link className={css.item} key={id} href={href} onNavigate={event=>startTask(event,href)}><Icon name={childIcons[id]} size={16}/>{label}</Link>)}</section>}
          {matches.map(g => <section key={g.name}><h2>{g.name}</h2>{g.children.map(d => item(d, true))}</section>)}
          {!matches.length && <p role="status">No matching pages. Try another name.</p>}
        </div>
      </dialog>
      <div className={css.content} id="workspace-content" tabIndex={-1}>{children}</div>
    </div>
  </NavigationContext.Provider>;
}
