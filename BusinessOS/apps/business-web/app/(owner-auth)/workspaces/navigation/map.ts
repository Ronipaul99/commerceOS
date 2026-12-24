// Child paths are canonical Next routes. Planned features deliberately have no href.
export const routes = {
  home: ["Overview", "", "workspaces switch create business"],
  onboarding: ["Workspace onboarding", "/onboarding", "guided setup activation"],
  imports: ["Import Center", "/imports", "upload mapping preview commit opening balances receipt"],
  products: ["Product Catalog", "/products", "products variants sku barcode media prices pricing discounts tax search"],
  categories: ["Catalog categories", "/catalog", "attributes presets taxonomy"],
  inventory: ["Inventory", "/inventory", "balances movements ledger receive issue opening"],
  holds: ["Stock holds", "/inventory/reservations", "reservations release"],
  adjustments: ["Stock adjustments", "/inventory/adjustments", "quarantine corrections damage"],
  counts: ["Stock counts", "/inventory/counts", "cycle physical variance"],
  transfers: ["Stock transfers", "/inventory/transfers", "transit dispatch receive"],
  monitor: ["Stock monitoring", "/inventory/monitor", "low stock reorder points investigations reconciliation"],
  bills: ["Supplier bills", "/supplier-bills", "vendor invoices outstanding payables match discrepancies"],
  receipts: ["Goods receipts", "/goods-receipts", "receiving GRN deliveries inspection"],
  purchases: ["Purchase orders", "/purchase-orders", "procurement supplier approvals draft purchasing"],
  bookings: ["Social bookings", "/social-bookings", "holds payment request expiry allocations"],
  social: ["Live sessions", "/social-sessions", "social live sales queue customer booking holds"],
  quotations: ["Quotations", "/quotations", "quote customer draft price revision acceptance"],
  enquiries: ["Enquiries", "/enquiries", "lead pipeline sales follow-up board tasks"],
  customers: ["Customers", "/customers", "customer directory contact addresses consent walk-in history"],
  suppliers: ["Suppliers", "/suppliers", "purchase vendor contacts payment terms lead time"],
  team: ["Employees", "/team", "team employees invites invitations"],
  roles: ["Roles and permissions", "/roles", "access assignments"],
  profile: ["Business profile", "/profile", "legal identity"],
  branches: ["Branches and locations", "/branches", "registers"],
  audit: ["Audit history", "/audit-history", "activity"],
  privacy: ["Data and privacy", "/data-and-privacy", "export"],
} as const;

export type PageId = keyof typeof routes;
export type Flags = Record<PageId, boolean>;
export type Destination = { label: string; id?: PageId; href?: string; keywords?: string };
export const destination = (id: PageId): Destination => {
  const [label, path, keywords] = routes[id];
  return { id, label, keywords, href: "/workspaces" + path };
};
const group = (name: string, pages: PageId[], planned: string[]) => ({
  name, children: [...pages.map(destination), ...planned.map((label): Destination => ({ label }))],
});

export const groups = [
  group("Workspace", ["home"], ["Action Center", "Approvals", "Dashboard"]),
  group("Sell", ["products", "categories", "customers", "enquiries", "quotations", "social", "bookings"], ["Orders", "Point of sale",
    "Promotions & price books"]),
  group("Operations", ["inventory", "holds", "adjustments", "counts", "transfers", "monitor", "suppliers", "purchases", "receipts", "bills"],
    ["Supplier payments", "Fulfilment", "Shipments", "Returns & exchanges"]),
  group("Finance", [], ["Payments & collections", "Settlements", "Refunds", "Cashbook", "Expenses",
    "Invoices & credit notes", "Reconciliation"]),
  group("Workforce", ["team", "roles"], ["Employee records", "Shifts", "Attendance", "Leave", "Payroll & payslips"]),
  group("Growth", [], ["Analytics & reports", "Automations"]),
  group("Administration", ["profile", "branches", "onboarding", "imports", "audit", "privacy"],
    ["Subscription & usage", "Sales channels", "API access", "Webhooks"]),
];

export function currentPage(path: string) {
  return groups.flatMap(g => g.children).find(d => d.href === path ||
    (d.id === "imports" && path === "/workspaces/imports/commit"));
}
