"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { EmptyState, PageHeader, Panel, StatusBadge, Toolbar } from "@businessos/ui-web";
import mark from "../sign-in/businessos-mark.svg";
import { groups } from "../workspaces/navigation/map";
import { Icon } from "../workspaces/navigation/icons";
import { ScreenBody } from "./views";
import screens from "./screens.json";
import css from "./review.module.css";

import type { IconName } from "../workspaces/navigation/icons";

const groupIcons: Record<string,IconName> = {
  "Workspace":"workspace","Sales & customers":"sales","Catalog & inventory":"box",
  "Purchasing":"truck","People":"people","Finance":"wallet","Settings":"settings",
};

type Screen = (typeof screens)[number];
const slug = (s: Screen) => s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const states = ["Sample", "Loading", "Empty", "Unavailable", "Stale", "Denied"] as const;
type View = (typeof states)[number];

export function ScreenReview() {
  const [screen, setScreen] = useState(screens[0]!);
  const [filter, setFilter] = useState("");
  const [view, setView] = useState<View>("Sample");
  const [category, setCategory] = useState(screen.group);
  const title = useRef<HTMLHeadingElement>(null);
  const mobile = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const jump = () => {
      const next = screens.find(s => slug(s) === window.location.hash.slice(1)) ?? screens[0]!;
      setScreen(next);
      setView("Sample");
      setCategory(next.group);
      setFilter("");
      mobile.current?.close();
      window.scrollTo(0, 0);
      requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
    };
    jump();
    window.addEventListener("hashchange", jump);
    return () => window.removeEventListener("hashchange", jump);
  }, []);

  const matches = screens.filter(s => [s.title, s.group, s.actor, ...s.ids, ...s.columns].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  function menu() {
    return <>
      <div className={css.logo}>
        <Image src={mark} alt="" unoptimized width={36} height={32} />
        <span>Amibey<small>BusinessOS</small></span>
      </div>
      <label className={css.filter}><span>Screen library</span>
        <input type="search" placeholder="Find screen or ID" value={filter} onChange={e => setFilter(e.target.value)} />
      </label>
      <nav aria-label="Screen library" className={css.menu}>
        {!matches.length && <p>No matching screens.</p>}
        {groups.map(group => {
          const items = matches.filter(s => s.group === group.name);
          if (!items.length) return null;
          const open = !!filter || category === group.name;
          return <div key={group.name}>
            <button aria-expanded={open} onClick={() => { setFilter(""); setCategory(open && !filter ? "" : group.name); }}>
              {group.name}<Icon name={open ? "down" : "right"} size={16} /></button>
            {open && items.map(s => <a key={s.title} href={"#" + slug(s)} aria-current={screen === s ? "page" : undefined}
              onClick={() => mobile.current?.close()}>{s.title}</a>)}
          </div>;
        })}
      </nav>
      <Link className={css.back} href="/workspaces">Return to workspaces</Link>
    </>;
  }
  const next = screens.find(s => s.title === screen.next)!;
  return <div className={css.review}>
    <aside className={css.side}>{menu()}</aside>
    <dialog ref={mobile} aria-label="Browse designs" className={css.mobileMenu}>
      <button aria-label="Close library" className={css.close} onClick={() => mobile.current?.close()}><Icon name="close" /></button>
      <div className={css.drawer}>{menu()}</div>
    </dialog>
    <header className={css.top}>
      <button className={css.toggle} aria-label="Browse screens" onClick={() => mobile.current?.showModal()}><Icon name="menu" /></button>
      <StatusBadge tone="info">Design preview</StatusBadge>
      <span>Sample data only</span>
      <label>View <select value={view} onChange={event => setView(event.target.value as View)}>
        {states.map(s => <option key={s}>{s}</option>)}</select></label>
    </header>
    <main className={css.main}>
      <PageHeader>
        <div className={css.identity}>
          <span className={css.symbol}><Icon size={24} name={groupIcons[screen.group] ?? "workspace"} /></span>
          <div><span className={css.crumb}>{screen.group} / {screen.actor}</span>
            <h1 tabIndex={-1} ref={title}>{screen.title}</h1><p>{screen.goal}</p></div>
        </div>
        {screen.next !== screen.title && <a href={"#" + slug(next)}>Preview {screen.next} <Icon name="right" size={16} /></a>}
      </PageHeader>
      {view === "Sample" ? <ScreenBody key={screen.title} screen={screen} /> :
        <Panel>
          <EmptyState title={{
            Loading: "Loading " + screen.title.toLowerCase() + "...", Empty: "No records yet",
            Unavailable: "Could not load this view", Stale: "This view needs a refresh", Denied: "Access required",
          }[view]}>
            <p>{view === "Denied" ? "Ask your workspace owner to review your access." :
              view === "Empty" ? "No matching records in this workspace." : screen.exception}</p>
            <button onClick={() => setView("Sample")}>Restore sample</button>
          </EmptyState>
        </Panel>}
      <div className={css.info}>
        <Toolbar><strong>{screen.ids.join(" / ")}</strong><span>{screen.kind} design</span></Toolbar>
        <p>{screen.exception}. Preview actions do not update business data.</p>
      </div>
    </main>
  </div>;
}
