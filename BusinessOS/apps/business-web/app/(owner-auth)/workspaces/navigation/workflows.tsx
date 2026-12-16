"use client";

import type { IconName } from "./icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContext } from "react";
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

const identity: Record<PageId, [IconName, string]> = {
  home: ["workspace","Open a business or pick up your next task."],
  onboarding: ["checklist","Complete your business details and review activation."],
  profile: ["building","Check published details and review proposed changes."],
  branches: ["location","Manage stock locations and registers by branch."],
  team: ["people","Invite employees and manage their workspace access."],
  roles: ["shield","Check who can act at each branch."],
  imports: ["upload","Validate spreadsheet data before importing."],
  products: ["box","Find a SKU or manage variants, images and prices."],
  categories: ["tags","Organize products and define shared attributes."],
  inventory: ["layers","Check availability and record stock movements."],
  counts: ["checklist","Track count progress and resolve differences."],
  transfers: ["truck","Track stock from request through receipt."],
  holds: ["hold","Check commitments against available quantities."],
  adjustments: ["settings","Review stock changes and track quarantined units."],
  monitor: ["pulse","Check low stock, investigate differences and set reorder points."],
  audit: ["history","Trace changes by person, event and date."],
  privacy: ["lock","Request a copy of your data or track a privacy review."],
};

export function WorkspaceHeader({ title, titleId, description, children }: {
  title: ReactNode; titleId?: string; description?: ReactNode; children?: ReactNode;
}) {
  const nav = useContext(NavigationContext);
  const path = usePathname();
  const id = currentPage(path)?.id ?? "home";
  const [icon, hint] = identity[id];
  const actions = steps[id].filter(([target]) => nav?.allowed.has(target));
  const receipt = path.endsWith("/commit");
  return <header className={styles.heading}>
    <div className={styles.identity}>
      <span className={styles.icon}><Icon name={receipt ? "receipt" : icon} size={24}/></span>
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
