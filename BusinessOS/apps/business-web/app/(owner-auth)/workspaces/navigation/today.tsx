"use client";

import { useContext, useEffect, useState } from "react";
import { BusinessOSApiClient } from "@businessos/api-client";
import type { MonitorLocations, MonitorPage, WorkspaceSummary } from "@businessos/api-contracts";
import { Toolbar } from "@businessos/ui-web";
import { NavigationContext } from "./context";
import { monitorPath, StepLink } from "./workflows";
import { Icon } from "./icons";
import styles from "./workflows.module.css";

function SetupProgress({ revision }: { revision: number }) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>();
  useEffect(() => {
    const controller = new AbortController();
    const api = new BusinessOSApiClient(window.location.origin, () => "");
    void api.getOnboarding({ signal: controller.signal, workspaceContextVersion: revision }).then(({ steps }) => {
      const guided = steps.filter(s => ["OWNER_BUSINESS", "LEGAL_ADDRESS", "BRANCH_LOCATIONS", "GO_LIVE_CHECK"].includes(s.key));
      if (!controller.signal.aborted) setProgress({ done: guided.filter(s => s.status === "COMPLETE").length, total: guided.length });
    }).catch(() => { if (!controller.signal.aborted) setProgress(null); });
    return () => controller.abort();
  }, [revision]);
  return <section className={styles.section}>
    <h3>Prepare your workspace</h3>
    {progress ? <>
      <progress aria-label="Guided setup" value={progress.done} max={progress.total} />
      <p>{progress.done} of {progress.total} guided steps complete</p>
    </> : <p role="status">{progress === null ? "Open setup to check progress." : "Checking setup..."}</p>}
  </section>;
}

function StockOverview({ revision, options }: { revision: number; options: MonitorLocations }) {
  const [selected, choose] = useState("");
  const location = options.items.find(l => l.locationId === selected) ?? options.items[0];
  const [result, setResult] = useState<{ LOW: MonitorPage; DRIFT: MonitorPage } | null>();
  const [retry, refresh] = useState(0);
  useEffect(() => {
    if (!location) return;
    const controller = new AbortController();
    const api = new BusinessOSApiClient(window.location.origin, () => "");
    const { branchId, locationId } = location;
    const read = (view: "LOW" | "DRIFT") => api.listStockMonitor({ branchId, locationId, view, limit: 5 },
      { signal: controller.signal, workspaceContextVersion: revision });
    void Promise.all([read("LOW"), read("DRIFT")]).then(([LOW, DRIFT]) => {
      if (!controller.signal.aborted) setResult({ LOW, DRIFT });
    }).catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [location, revision, retry]);
  if (!location) return null;
  return <section className={styles.section} aria-label="Stock overview">
    <Toolbar><h3>Stock to review</h3>
      <select aria-label="Overview location" value={location.locationId} onChange={e => {
        setResult(undefined);
        choose(e.target.value);
      }}>{options.items.map(l => <option key={l.locationId} value={l.locationId}>{l.label}</option>)}</select>
    </Toolbar>
    {(!options.accepting || options.exhausted) && <p role="alert">Monitoring paused. These results may be stale.</p>}
    {result ? <div className={styles.metrics}>
      {(["LOW", "DRIFT"] as const).map(view => {
        const page = result[view];
        return <StepLink key={view} attention={page.items.length > 0} href={monitorPath(location.branchId, location.locationId, revision, view)}>
          <span>{view === "LOW" ? "Low stock" : "Investigations"}<Icon name="right" size={16} /></span>
          <strong>{page.items.length}{page.nextCursor && "+"}</strong>
          <small>{page.items.slice(0, 3).map(item => item.sku).join(", ") || "No items flagged"}</small>
        </StepLink>;
      })}
    </div> : result === null ? <div role="alert">Stock overview unavailable. <button type="button" onClick={() => {
      setResult(undefined); refresh(n => n + 1);
    }}>Try again</button></div> : <p role="status">Checking stock...</p>}
    <small>{options.completedAt ? "Last full check " + new Date(options.completedAt).toLocaleString() : "First full check pending."}</small>
  </section>;
}

export function Today({ summary }: { summary: WorkspaceSummary }) {
  const nav = useContext(NavigationContext);
  if (summary.tenant.status === "DRAFT" && nav?.allowed.has("onboarding")) return <SetupProgress revision={summary.contextVersion} />;
  if (nav?.monitor && nav.allowed.has("monitor")) return <StockOverview revision={summary.contextVersion} options={nav.monitor} />;
  return null;
}
