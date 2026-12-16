"use client";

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
import type { Destination, Flags } from "./map";
import css from "./shell.module.css";

const icons: IconName[] = ["workspace", "sales", "box", "truck", "wallet", "people", "settings"];

export function WorkspaceShell({ flags, children }: { flags: Flags; children: ReactNode }) {
  const path = usePathname();
  const scope = useScope(path, flags);
  const { workspace, allowed, guard } = scope;
  const current = currentPage(path);
  const index = groups.findIndex(g => current && g.children.includes(current));
  const [expanded, setExpanded] = useState<number | null>(null);
  const open = expanded ?? index;
  const [rail, setRail] = useState(false);
  const [query, setQuery] = useState("");
  const drawer = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLDialogElement>(null);
  const term = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    drawer.current?.close();
    search.current?.close();
    setQuery("");
  }, [path, workspace?.tenant.id, workspace?.membership.id]);

  useEffect(() => { setExpanded(null); }, [path]);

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
    search.current?.close();
    drawer.current?.close();
  }
  function visible(d: Destination) {
    return !d.id || allowed.has(d.id);
  }
  function item(d: Destination, searching = false) {
    const selected = current === d;
    if (!d.href) return <span key={d.label} className={css.item} aria-disabled="true">
      <span>{d.label}</span><small>Planned</small></span>;
    return <Link key={d.href} href={d.href} className={css.item} prefetch={false}
      aria-current={selected && !searching ? "page" : undefined} onNavigate={leave}>
      {d.label}{searching && <Icon name="right" size={16} />}</Link>;
  }

  function sidebar(mobile: boolean) {
    const compact = rail && !mobile;
    return <>
      <div className={css.brand}>
        <Link href="/workspaces" aria-label="Amibey BusinessOS home" onNavigate={leave}>
          <Image src={mark} width={39} height={34} alt="" unoptimized />
          {!compact && <span>Amibey<small>BusinessOS</small></span>}
        </Link>
        {mobile && <button className={css.icon} aria-label="Close navigation" onClick={() => drawer.current?.close()}><Icon name="close" /></button>}
      </div>
      <nav className={css.menu} aria-label="Business navigation" ref={mobile ? undefined : bar}>
        {groups.map((group, i) => {
          const shown = open === i && !compact;
          const id = (mobile ? "drawer-" : "side-") + i;
          const entries = group.children.filter(visible);
          const planned = entries.every(d => !d.href);
          return <div key={group.name}>
            <button className={css.parent} aria-label={group.name} aria-description={planned ? "Planned features" : undefined} aria-expanded={shown} aria-controls={id}
              title={compact ? group.name : undefined} data-current={index === i}
              onClick={() => { if (compact) setRail(false); setExpanded(shown ? -1 : i); }}>
              <Icon name={icons[i]!} />
              {!compact && <><span>{group.name}</span>{planned && !shown
                ? <span className={css.planned}>Planned</span> : null}
                <Icon name={shown ? "down" : "right"} size={16} /></>}
            </button>
            <div className={css.children} id={id} hidden={!shown}>{shown && entries.map(d => item(d))}</div>
          </div>;
        })}
      </nav>
      <div className={css.plan} title="Subscription plan unavailable">
        <Icon name="card" />{!compact && <div>Subscription plan<small>Plan details unavailable</small></div>}
      </div>
    </>;
  }
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = groups.map(group => ({ ...group, children: group.children.filter(d => visible(d) &&
    words.every(word => [group.name, d.label, d.keywords].join(" ").toLowerCase().includes(word))) }))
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
        <button className={css.toggle} aria-label={rail ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setRail(!rail)}>
          <Icon name="panel" /></button>
        <button className={css.mobile} aria-label="Open navigation" onClick={() => drawer.current?.showModal()}>
          <Icon name="menu" /></button>
        <div className={css.trail}>
          {index > 0 && <><span>{groups[index]?.name}</span><Icon name="right" size={16} /></>}
          <strong>{path === "/workspaces/imports/commit" ? "Review import" : current?.label}</strong>
        </div>
        <button className={css.find} aria-label="Find a page" onClick={() => {
          setQuery(""); search.current?.showModal(); term.current?.focus();
        }}><Icon name="search" size={18} /><span>Find a page</span></button>
        {scope.failed ? <button className={css.retry} onClick={scope.retry}>Retry navigation</button> :
          <Link className={css.switcher} href="/workspaces#workspace-list" onNavigate={leave}
            title={workspace?.tenant.displayName} aria-label={"Switch workspace" + (workspace ? ", " + workspace.tenant.displayName : "")}>
            <Icon name="building" size={18} /><span>{workspace?.tenant.displayName ?? "Workspaces"}</span><Icon name="down" size={16} />
          </Link>}
        <button className={css.notify} disabled title="Notifications are planned" aria-label="Notifications, planned"><Icon name="bell" /></button>
        <Link href="/account" className={css.account} aria-label="Your account" title="Account and security" onNavigate={leave}>
          <Icon name="account" /></Link>
      </header>
      <dialog className={css.search} aria-label="Find a page" ref={search} onClose={() => setQuery("")}>
        <div className={css.searchBox}><Icon name="search" />
          <input ref={term} type="search" aria-label="Search pages" placeholder="Search pages or tasks" value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={e => { if (e.key === "Enter") search.current?.querySelector("a")?.click(); }} />
          <button className={css.icon} aria-label="Close search" onClick={() => search.current?.close()}><Icon name="close" /></button>
        </div>
        <div className={css.results}>
          {matches.map(g => <section key={g.name}><h2>{g.name}</h2>{g.children.map(d => item(d, true))}</section>)}
          {!matches.length && <p role="status">No matching pages. Try another name.</p>}
        </div>
      </dialog>
      <div className={css.content} id="workspace-content" tabIndex={-1}>{children}</div>
    </div>
  </NavigationContext.Provider>;
}
