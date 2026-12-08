"use client";

import Image from "next/image";
import { useState } from "react";
import mark from "../(owner-auth)/sign-in/businessos-mark.svg";
import retailArtwork from "./retail-hero.webp";
import { LandingIcon, type LandingIconName } from "./landing-icon";
import styles from "./landing.module.css";

type Category = "sales" | "operations" | "team" | "growth";

type Product = {
  id: string;
  title: string;
  icon: LandingIconName;
  category: Category;
  summary: string;
  highlights: readonly string[];
  columns: readonly [string, string, string];
  rows: ReadonlyArray<readonly [string, string, string]>;
  staging?: boolean;
};

const products: readonly Product[] = [
  { id: "orders", title: "Orders & Sales", icon: "cart", category: "sales",
    summary: "A single view for the orders a seller takes online or in person.",
    highlights: ["Bring orders into one list", "See each order’s current status", "Keep track of what needs to ship"],
    columns: ["Order", "Channel", "Status"], rows: [["ORD-1042", "Counter", "Processing"], ["ORD-1041", "Telephone", "Shipped"], ["ORD-1040", "Online store", "Pending"]] },
  { id: "inventory", title: "Inventory", icon: "box", category: "operations",
    summary: "A stock view organized by product, variant and location.",
    highlights: ["See stock by location", "Track variants separately", "Keep reserved and available stock distinct"],
    columns: ["Item", "Location", "Stock"], rows: [["Indigo kurta", "Main branch", "Available"], ["Gold earrings", "Main branch", "Reserved"], ["Linen scarf", "North branch", "Low stock"]] },
  { id: "customers", title: "Customers (CRM)", icon: "people", category: "sales",
    summary: "A customer record tied to order history and service follow-up.",
    highlights: ["Keep customer details together", "See the related orders", "Know which follow-ups are due"],
    columns: ["Customer", "Last order", "Follow-up"], rows: [["Sample customer A", "ORD-1042", "Open"], ["Sample customer B", "ORD-1041", "Complete"], ["Sample customer C", "ORD-1040", "Pending"]] },
  { id: "storefront", title: "Storefront Builder", icon: "store", category: "growth",
    summary: "A concept for presenting a seller’s catalogue on a branded shop.",
    highlights: ["Group products into collections", "Preview how the catalogue is organized", "Give the shop a consistent identity"],
    columns: ["Collection", "Placement", "Status"], rows: [["New arrivals", "Home", "Draft"], ["Jewellery", "Collections", "Draft"], ["Festive edit", "Featured", "Draft"]] },
  { id: "team", title: "Employees & Team", icon: "shield", category: "team", staging: true,
    summary: "Give teammates access to the branches where they work using roles and permissions.",
    highlights: ["Review a teammate’s access", "Assign a branch-specific role", "Revoke access as responsibilities change"],
    columns: ["Role", "Branch", "Status"], rows: [["Cashier", "North branch", "Active"], ["Branch manager", "Main branch", "Active"]] },
  { id: "analytics", title: "Analytics & Reports", icon: "chart", category: "growth",
    summary: "A view of the numbers sellers need to review a period of trading.",
    highlights: ["Review sales by period", "Understand order volume", "See which products need attention"],
    columns: ["Report", "Period", "View"], rows: [["Sales overview", "This week", "Summary"], ["Order volume", "This month", "By channel"], ["Stock movements", "This month", "By branch"]] },
  { id: "finance", title: "Finance & Billing", icon: "wallet", category: "operations",
    summary: "A way to keep order balances and payment records together.",
    highlights: ["See deposits against orders", "Review outstanding balances", "Follow payment status"],
    columns: ["Record", "Type", "Status"], rows: [["ORD-1042", "Deposit", "Received"], ["ORD-1041", "Balance", "Due"], ["ORD-1040", "Payment", "Pending"]] },
  { id: "workspaces", title: "Workspaces & Branches", icon: "branch", category: "operations", staging: true,
    summary: "Create your business workspace and organize the locations your team operates.",
    highlights: ["Switch between your workspaces", "Keep a branch directory", "Set the context for team permissions"],
    columns: ["Location", "Code", "Status"], rows: [["Main branch", "MAIN", "Active"], ["North branch", "NORTH", "Active"], ["Dispatch center", "DISPATCH", "Active"]] },
];

const categories: ReadonlyArray<{ value: "all" | Category; label: string; icon: LandingIconName }> = [
  { value: "all", label: "All-in-One", icon: "grid" }, { value: "sales", label: "Sales", icon: "cart" },
  { value: "operations", label: "Operations", icon: "box" }, { value: "team", label: "Team", icon: "people" },
  { value: "growth", label: "Growth", icon: "chart" },
];

function ProductPreview({ product, device = false }: { product: Product; device?: boolean }) {
  return <div className={device ? styles.device : styles.scene} aria-hidden="true">
    <div className={styles.preview}>
      <div className={styles.previewSide}>
        <div className={styles.previewBrand}><Image src={mark} alt="" width={27} height={24} unoptimized /> <span>Amibey<strong>BusinessOS</strong></span></div>
        {products.slice(0, 6).map(item => <span key={item.id} data-current={product.id === item.id}>
          <LandingIcon name={item.icon} />{item.title}</span>)}
      </div>
      <div className={styles.previewBody}>
        <div className={styles.previewTop}><span>{product.staging ? "Staging preview" : "Concept preview"}</span><span>Example data</span></div>
        <strong className={styles.previewTitle}>{product.title}</strong>
        <div className={styles.previewTable}>
          <div>{product.columns.map(column => <b key={column}>{column}</b>)}</div>
          {product.rows.map(([name, group, status], index) => <div key={name}>
            <span>{name}</span><span>{group}</span><span className={styles.previewStatus} data-row={index}>{status}</span>
          </div>)}
        </div>
      </div>
    </div>
    {device ? <>
      <div className={styles.deviceBase} />
      <div className={styles.phone}>
        <Image src={retailArtwork} alt="" unoptimized />
        <span>At the counter</span>
      </div>
    </> : <div className={styles.previewCallout}>
      <span><LandingIcon name={product.icon} /></span><div><strong>{product.title}</strong><small>{product.staging ? "In staging" : "Product concept"}</small></div>
    </div>}
  </div>;
}

export function WorkspaceTour() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [category, setCategory] = useState<Category | "all">("all");
  const active = products[activeIndex]!;
  const filters = category === "all"
    ? products.slice(0, 6)
    : products.filter(product => product.category === category);
  const split = Math.ceil(filters.length / 2);

  function move(step: number) {
    setActiveIndex(index => (index + step + products.length) % products.length);
  }

  function featureCard(product: Product) {
    return <a className={styles.featureCard} key={product.id} href="#tour-content" onClick={() => {
      setActiveIndex(products.indexOf(product));
    }}>
      <span className={styles.featureIcon} data-color={product.category}><LandingIcon name={product.icon} /></span>
      <span><strong>{product.title}</strong><small>{product.summary}</small></span>
      <LandingIcon name="next" />
    </a>;
  }

  return <>
    <section id="workspace-tour" className={`${styles.section} ${styles.tour}`} aria-labelledby="tour-title">
      <div className={styles.wrap}>
        <header className={styles.sectionHeading}>
          <p className={styles.eyebrow}>Why Amibey BusinessOS</p>
          <h2 id="tour-title">Bring your selling, operations and team <em>into one place</em></h2>
          <p>Explore the workspace features in staging and the concepts for future releases.</p>
        </header>
        <div className={styles.tourLayout} id="tour-content">
          <div className={styles.tourNavigation} role="group" aria-label="Product areas">
            {products.map((product, index) => <button key={product.id} type="button" aria-pressed={activeIndex === index}
              aria-controls="product-tour-panel" onClick={() => setActiveIndex(index)}>
              <LandingIcon name={product.icon} />{product.title}
            </button>)}
          </div>
          <div className={styles.tourCopy} id="product-tour-panel" aria-live="polite" aria-atomic="true">
            <p className={styles.previewLabel}>{active.staging ? "In staging" : "Concept preview"}</p>
            <h3>{active.title}</h3>
            <p>{active.summary}</p>
            <ul>{active.highlights.map(item => <li key={item}><span><LandingIcon name="check" /></span>{item}</li>)}</ul>
          </div>
          <ProductPreview product={active} />
        </div>
        <div className={styles.tourControls} role="group" aria-label="Preview navigation">
          <button type="button" aria-label="Previous preview" onClick={() => move(-1)}><LandingIcon name="previous" /></button>
          <span>{activeIndex + 1} / {products.length}</span>
          <button type="button" aria-label="Next preview" onClick={() => move(1)}><LandingIcon name="next" /></button>
        </div>
      </div>
    </section>

    <section id="features" className={`${styles.section} ${styles.features}`} aria-labelledby="features-title">
      <div className={styles.wrap}>
        <header className={styles.sectionHeading}>
          <p className={styles.eyebrow}><LandingIcon name="grid" /> Features</p>
          <h2 id="features-title">A business OS for <em>retail and small business</em></h2>
          <p>Explore the product areas designed around the day-to-day work of running a shop.</p>
        </header>
        <div className={styles.filters} role="group" aria-label="Filter feature areas">
          {categories.map(({ value, label, icon }) => <button type="button" key={value} aria-pressed={category === value}
            aria-controls="landing-features" onClick={() => setCategory(value)}><LandingIcon name={icon} />{label}</button>)}
        </div>
        <div className={styles.featureLayout} id="landing-features">
          <div className={styles.featureStack}>{filters.slice(0, split).map(featureCard)}</div>
          <ProductPreview product={filters.find(product => product.id === active.id) ?? filters[0]!} device />
          <div className={styles.featureStack}>{filters.slice(split).map(featureCard)}</div>
        </div>
      </div>
    </section>
  </>;
}
