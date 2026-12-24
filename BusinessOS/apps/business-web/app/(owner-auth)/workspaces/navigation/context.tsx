"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { BusinessOSApiClient } from "@businessos/api-client";
import type { MonitorLocations, WorkspaceSummary } from "@businessos/api-contracts";
import type { Flags, PageId } from "./map";

type Guard = () => boolean;
type Navigation = {
  publish: (workspace?: WorkspaceSummary) => void;
  guard: RefObject<Guard | null>;
  allowed: ReadonlySet<PageId>;
  monitor?: MonitorLocations | undefined;
};

export const NavigationContext = createContext<Navigation | null>(null);

export function useWorkspaceHome(summary?: WorkspaceSummary) {
  const nav = useContext(NavigationContext)!;
  const publish = nav.publish;
  useLayoutEffect(() => {
    publish(summary);
    return () => publish(undefined);
  }, [publish, summary]);
  return nav.allowed;
}

// Shared navigation must honor the same draft checks as each screen's own exit link.
export function useNavigationGuard(check: Guard) {
  const guard = useContext(NavigationContext)?.guard;
  useLayoutEffect(() => {
    if (!guard) return;
    guard.current = check;
    return () => { guard.current = null; };
  }, [guard, check]);
}

export function useScope(path: string, flags: Flags) {
  const guard = useRef<Guard | null>(null);
  const [home, publish] = useState<WorkspaceSummary>();
  const [remote, setRemote] = useState<{ path: string; workspace: WorkspaceSummary }>();
  const [error, setError] = useState(false);
  const [revision, refresh] = useState(0);
  const [access, setAccess] = useState<{ workspace: WorkspaceSummary; pages: Set<PageId>; monitor: MonitorLocations | undefined }>();
  const selected = path === "/workspaces" ? home : remote?.path === path ? remote.workspace : undefined;
  const workspace = selected?.membership.status === "ACTIVE" && selected.tenant.status !== "SUSPENDED" ? selected : undefined;

  useEffect(() => {
    if (path === "/workspaces") return; // The switcher owns refresh, selection and cross-tab events here.
    let controller: AbortController;
    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      setRemote(undefined);
      setError(false);
      try {
        const api = new BusinessOSApiClient(window.location.origin, () => "");
        const { activeContext: active } = await api.listWorkspaces({}, { signal });
        if (!active || signal.aborted) return;
        const current = await api.getCurrentWorkspace({ signal, workspaceContextVersion: active.contextVersion });
        if (!signal.aborted && current.contextVersion === active.contextVersion && current.tenant.id === active.tenantId
          && current.membership.id === active.membershipId) setRemote({ path, workspace: current });
      } catch { if (!signal.aborted) setError(true); }
    };
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message", load);
    window.addEventListener("focus", load);
    window.addEventListener("online", load);
    void load();
    return () => {
      controller.abort();
      channel?.close();
      window.removeEventListener("focus", load);
      window.removeEventListener("online", load);
    };
  }, [path, revision]);

  useEffect(() => {
    if (!workspace) return;
    const owner = workspace.membership.kind === "OWNER";
    const controller = new AbortController();
    const api = new BusinessOSApiClient(window.location.origin, () => "");
    const options = { signal: controller.signal, workspaceContextVersion: workspace.contextVersion };
    const one = { limit: 1 };
    const pages = new Set<PageId>();
    let monitor: MonitorLocations | undefined;
    function allow(id: PageId) {
      if (!controller.signal.aborted && workspace) {
        pages.add(id);
        setAccess({ workspace, monitor, pages: new Set(pages) });
      }
    }
    // Reuse the same scoped reads as the operational screens. Keep only the permitted monitor locations for workspace handoffs.
    function check(id: PageId, read: () => Promise<boolean>) {
      if (flags[id]) void read().then(ok => { if (ok) allow(id); }).catch(() => {
        // A missing grant, unavailable feature or aborted request cannot grant navigation.
      });
    }
    check("profile", async () => Boolean(await api.getBusinessProfile(options)));
    if (!owner) check("branches", async () => Boolean(await api.listBranchSettings(one, options)));
    if (workspace.tenant.status !== "ACTIVE") return () => controller.abort();
    if (owner) check("bills", async () => Boolean(await api.listSupplierBills({limit:1},options)));
    if (owner) check("receipts", async () => Boolean(await api.listReceivingOrders({limit:1},options)));
    if (owner) check("purchases", async () => Boolean(await api.getPurchaseOptions({},options)));
    if (owner) check("bookings", async () => {
      const branch=(await api.getSocialOptions({},options)).branches[0];
      return !!branch && !!(await api.listSocialBookings({branchId:branch.id},options));
    });
    if (owner) check("social", async () => Boolean((await api.getSocialOptions({},options)).branches.length));
    if (owner) check("quotations", async () => Boolean((await api.getQuotationOptions({},options)).branches.length));
    if (owner) check("enquiries", async () => Boolean((await api.getEnquiryOptions(options)).branches.length));
    if (owner) check("customers", async () => Boolean(await api.getCustomerOptions(options)));
    if (owner) check("suppliers", async () => Boolean(await api.getSupplierOptions(options)));
    check("monitor", async () => { monitor = await api.listMonitorLocations(options); return monitor.items.length > 0; });
    check("transfers", async () => (await api.getTransferOptions(one, options)).routes.length > 0);
    if (!owner) {
      check("holds", async () => (await api.listAvailability(one, options)).items.length > 0);
      check("counts", async () => (await api.getCountOptions(one, options)).locations.length > 0);
      check("adjustments", async () => Boolean(await api.listAdjustmentRequests(one, options)));
    }
    return () => controller.abort();
  }, [workspace, flags]);

  const allowed = new Set<PageId>(["home"]);
  if (workspace) {
    const owner = workspace.membership.kind === "OWNER";
    for (const id of Object.keys(flags) as PageId[]) {
      if (!flags[id]) continue;
      if (workspace.tenant.status === "DRAFT" && ["counts", "holds", "adjustments"].includes(id)) continue;
      if (id === "roles" || (owner && id !== "bills" && id !== "receipts" && id !== "purchases" && id !== "social" && id !== "bookings" && id !== "quotations" && id !== "enquiries" && id !== "customers" && id !== "suppliers" && id !== "monitor" && id !== "transfers" && id !== "profile") ||
        (access?.workspace === workspace && access.pages.has(id))) allowed.add(id);
    }
  }
  return { workspace, allowed, monitor: workspace && access?.workspace === workspace ? access.monitor : undefined, guard, publish, failed: path !== "/workspaces" && error, retry: () => refresh(n => n + 1) };
}
