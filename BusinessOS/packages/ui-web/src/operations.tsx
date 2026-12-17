import type { ComponentPropsWithoutRef, ReactNode } from "react";

export function PageHeader({ className = "", ...props }: ComponentPropsWithoutRef<"header">) {
  return <header {...props} className={"ads-page-header " + className} />;
}

export function Panel({ className = "", ...props }: ComponentPropsWithoutRef<"section">) {
  return <section {...props} className={"ads-panel " + className} />;
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="ads-toolbar">{children}</div>;
}

type Tone = "success" | "warning" | "neutral" | "error" | "info";

export function StatusBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className="ads-badge" data-tone={tone}>{children}</span>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="ads-empty" role="status"><strong>{title}</strong>{children}</div>;
}

export function Facts({ items }: { items: ReadonlyArray<[string, ReactNode]> }) {
  return <dl className="ads-facts">{items.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export type Column<T> = {
  name: string;
  render: (row: T) => ReactNode;
  numeric?: boolean;
};

export function DataTable<T>({ label, columns, rows, rowKey }: {
  label: string;
  columns: ReadonlyArray<Column<T>>;
  rows: readonly T[];
  rowKey: (row: T) => string;
}) {
  return <div className="ads-results">
    <table aria-label={label}>
      <thead><tr>{columns.map(col => <th key={col.name} scope="col" data-numeric={col.numeric}>{col.name}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={rowKey(row)}>{columns.map(col =>
        <td key={col.name} data-numeric={col.numeric}>
          <span className="ads-cell-label" aria-hidden="true">{col.name}</span>
          <div>{col.render(row)}</div>
        </td>)}</tr>)}</tbody>
    </table>
  </div>;
}

export function ProcessSteps({ steps, current, label }: { steps: string[]; current: number; label: string }) {
  return <ol className="ads-process" aria-label={label}>
    {steps.map((name, index) => <li key={name} aria-current={index === current ? "step" : undefined}>
      <span aria-hidden="true">{index + 1}</span>{name}
    </li>)}
  </ol>;
}

export function SectionLinks({ sections }: { sections: [string, string][] }) {
  return <nav className="ads-section-links" aria-label="On this page">
    {sections.map(([id, label]) => <a key={id} href={"#" + id}>{label}</a>)}
  </nav>;
}
