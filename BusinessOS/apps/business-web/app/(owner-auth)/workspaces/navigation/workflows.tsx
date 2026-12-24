"use client";


import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext, useEffect } from "react";
import type { ReactNode } from "react";
import { NavigationContext } from "./context";
import { currentPage, routes } from "./map";
import type { PageId } from "./map";
import { Icon } from "./icons";
import styles from "./task.module.css";

type Step = [PageId, string];
const steps: Record<PageId, Step[]> = {
  home: [],
  onboarding: [["profile","Set up billing details"],["branches","Add a location"],["imports","Bring in data"]],
  imports: [["products","Check products"],["inventory","Verify balances"],["onboarding","Review setup"]],
  categories: [["products","Build your catalog"],["imports","Import a spreadsheet"]],
  products: [["categories","Edit categories"],["imports","Import products"],["inventory","Check balances"]],
  inventory: [["products","Manage SKUs"],["holds","Review holds"],["counts","Count stock"],["transfers","Move stock"],["monitor","Review alerts"]],
  holds: [["adjustments","Review corrections"],["monitor","Check discrepancies"]],
  counts: [["adjustments","Review adjustments"],["monitor","Check discrepancies"]],
  transfers: [["counts","Check stock counts"],["monitor","Review alerts"]],
  adjustments: [["counts","Check stock counts"],["audit","Review change history"]],
  bills: [["receipts","Goods receipts"],["purchases","Purchase orders"]],
  receipts: [["purchases","Purchase orders"],["adjustments","Review isolation"]],
  purchases: [["suppliers","Review suppliers"],["products","Review products"]],
  bookings: [["social","Live sessions"],["customers","Find customers"]],
  social: [["bookings","Social bookings"],["customers","Find customers"],["holds","Review holds"]],
  quotations: [["customers","Find customers"],["enquiries","Review follow-ups"]],
  enquiries: [["quotations","Prepare quotation"],["customers","Find customers"]],
  customers: [["enquiries","Review enquiries"],["branches","Review branches"]],
  suppliers: [["branches","Review branches"]],
  monitor: [["counts","Verify a count"],["adjustments","Review adjustments"]],
  branches: [["team","Assign people"],["roles","Check branch access"],["inventory","Check stock"]],
  profile: [["branches","Set up locations"],["onboarding","Review activation"],["audit","Check changes"]],
  team: [["roles","Manage permissions"],["branches","Review locations"],["audit","Review team activity"]],
  roles: [["team","Manage people"],["branches","Review locations"],["audit","Check access changes"]],
  audit: [["roles","Review access"],["privacy","Manage data requests"]],
  privacy: [["audit","Review activity"],["roles","Check permissions"]],
};

export function StepLink({ href, children, className, attention }: { href: string; attention?: boolean; children: ReactNode; className?: string }) {
  const nav = useContext(NavigationContext);
  return <Link data-attention={attention} href={href} prefetch={false} className={className} onNavigate={event => {
    if (nav?.guard.current && !nav.guard.current()) event.preventDefault();
  }}>{children}</Link>;
}

const identity: Record<PageId, string> = {
  home: "Open a business or pick up your next task.",
  onboarding: "Complete your business details and review activation.",
  profile: "Check published details and review proposed changes.",
  branches: "Manage stock locations and registers by branch.",
  team: "Invite employees and manage their workspace access.",
  roles: "Check who can act at each branch.",
  imports: "Validate spreadsheet data before importing.",
  products: "Find a SKU or manage variants, images and prices.",
  categories: "Organize products and define shared attributes.",
  inventory: "Check availability and record stock movements.",
  counts: "Track count progress and resolve differences.",
  transfers: "Track stock from request through receipt.",
  holds: "Check commitments against available quantities.",
  adjustments: "Review stock changes and track quarantined units.",
  bills: "Check supplier invoices against deliveries and track draft amounts due.",
  receipts: "Inspect deliveries, add accepted goods to stock and isolate exceptions.",
  purchases: "Draft orders, review approvals and track open quantities by supplier.",
  bookings: "Check deadlines, record payment requests and allocate held stock.",
  social: "Queue products, hold stock for customers and review session activity.",
  quotations: "Review prices, record customer acceptance and prepare a draft order.",
  enquiries: "Track customer interest, assign the next follow-up and record outcomes.",
  customers: "Find a returning customer or continue without collecting personal details.",
  suppliers: "Find a supplier, check agreed terms and manage branch availability.",
  monitor: "Check low stock, investigate differences and set reorder points.",
  audit: "Trace changes by person, event and date.",
  privacy: "Request a copy of your data or track a privacy review.",
};

export function WorkspaceHeader({ title, titleId, description, children }: {
  title: ReactNode; titleId?: string; description?: ReactNode; children?: ReactNode;
}) {
  const nav = useContext(NavigationContext);
  const path = usePathname();
  const id = currentPage(path)?.id ?? "home";
  const hint = identity[id];
  const actions = steps[id].filter(([target]) => nav?.allowed.has(target));

  return <header className={styles.heading}>
    <div className={styles.identity}>
      <div><h1 id={titleId}>{title}</h1><p>{description || hint}</p></div>
    </div>
    <div className={styles.controls}>
      {children}
      {!!actions.length && <details className={styles.more} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }} onKeyDown={event => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}>
        <summary>Related tasks <Icon name="down" size={16}/></summary>
        <nav aria-label="Related tasks">
          {actions.map(([target,label]) => <StepLink key={target} href={"/workspaces" + routes[target][1]}>
            {label}<Icon name="right" size={16} />
          </StepLink>)}
        </nav>
      </details>}
    </div>
  </header>;
}

export function monitorPath(branch: string, location: string, revision: number, view: "LOW" | "DRIFT" | "SETTINGS", variant?: string) {
  const params = new URLSearchParams({ branch, location, revision: String(revision), view });
  if (variant) params.set("variant", variant);
  return "/workspaces/inventory/monitor?" + params;
}

// A shortcut may open a form but can never submit a command.
export function useTaskShortcut(hash: string, ready: boolean, open: () => void) {
  useEffect(() => {
    function handle() {
      if (ready && window.location.hash === hash) {
        window.history.replaceState(window.history.state,"",window.location.pathname + window.location.search);
        open();
      }
    }
    handle();
    window.addEventListener("hashchange",handle);
    return () => window.removeEventListener("hashchange",handle);
  },[hash,ready,open]);
}
