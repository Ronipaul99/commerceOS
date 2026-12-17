"use client";

import { useContext } from "react";
import { usePathname } from "next/navigation";
import { NavigationContext } from "../navigation/context";
import { StepLink } from "../navigation/workflows";
import styles from "../workspace.module.css";

export function InventoryTabs({ history, change }: { history?: boolean; change?: (value: boolean)=>void }) {
  const nav = useContext(NavigationContext);
  const path = usePathname();
  return <nav aria-label="Inventory views" className={styles.tabs}>
    {change ? <>
      <button type="button" aria-pressed={!history} onClick={()=>change(false)}>Stock balances</button>
      <button type="button" aria-pressed={!!history} onClick={()=>change(true)}>Stock history</button>
    </> : nav?.allowed.has("inventory") && <>
      <StepLink href="/workspaces/inventory">Stock balances</StepLink>
      <StepLink href="/workspaces/inventory#journal">Stock history</StepLink>
    </>}
    {nav?.allowed.has("holds") && (path.endsWith("/reservations") ?
      <a aria-current="page" href="#stock">Stock holds</a> : <StepLink href="/workspaces/inventory/reservations">Stock holds</StepLink>)}
    {nav?.allowed.has("adjustments") && (path.endsWith("/adjustments") ?
      <a aria-current="page" href="#requests">Stock adjustments</a> : <StepLink href="/workspaces/inventory/adjustments">Stock adjustments</StepLink>)}
  </nav>;
}
