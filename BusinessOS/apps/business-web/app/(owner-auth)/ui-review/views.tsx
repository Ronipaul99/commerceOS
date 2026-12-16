import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { DataTable, EmptyState, Facts, Panel, StatusBadge, Toolbar } from "@businessos/ui-web";
import type { Column } from "@businessos/ui-web";
import { Icon } from "../workspaces/navigation/icons";
import type screens from "./screens.json";
import css from "./review.module.css";

type Screen = (typeof screens)[number];
type Props = { screen: Screen };
type Row = string[];
type Inspect = (row: Row) => void;
const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
const number = (n: number) => new Intl.NumberFormat("en-IN").format(n);
const tone = (s: string) => /^(approved|ready|active|complete|paid|matched|verified|current|healthy|enabled|issued|received|accepted|completed|delivered|recorded|within limit)$/i.test(s)
  ? "success" : /^(failed|blocked|rejected|overdue|expired|damaged|unmatched)$/i.test(s) ? "error"
  : /^(open|partial|review|variance|pending|delayed|due|inspect|at limit|unfulfilled)$/i.test(s) ? "warning" : "neutral";

function details(screen: Screen, row: Row): [string, ReactNode][] {
  return screen.columns.map((name, index) => [name, row[index]]);
}

function InspectButton({ row, inspect }: { row: Row; inspect: Inspect }) {
  return <button className={css.textButton} onClick={() => inspect(row)}>{row[0]}<Icon name="right" size={16} /></button>;
}

function Directory({ screen, inspect }: Props & { inspect: Inspect }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [reverse, setReverse] = useState(false);
  const rows = screen.rows.filter(row => row.join(" ").toLowerCase().includes(search.trim().toLowerCase()) &&
    (!filter || row.at(-1) === filter));
  if (reverse) rows.reverse();
  const columns: Column<Row>[] = screen.columns.map((name, index) => ({
    name, numeric: screen.rows.every(row => /^\d+$/.test(row[index]!)),
    render: row => index === 0 ? <InspectButton row={row} inspect={inspect} /> :
      index === screen.columns.length - 1 ? <StatusBadge tone={tone(row[index]!)}>{row[index]}</StatusBadge> : row[index],
  }));
  return <Panel>
    <Toolbar>
      <h2>{screen.kind === "Queue" ? "Work queue" : screen.columns[0]+" directory"} <span className={css.count}>{rows.length}</span></h2>
      <button disabled data-variant="primary" title="Available after implementation">{screen.action}</button>
    </Toolbar>
    <div className={css.choices} role="group" aria-label={"Filter " + screen.title}>
      <button aria-pressed={!filter} onClick={()=>setFilter("")}>All <span className={css.count}>{screen.rows.length}</span></button>
      {Array.from(new Set(screen.rows.map(row => row.at(-1)!))).map(value =>
        <button key={value} aria-pressed={filter === value} onClick={()=>setFilter(value)}>
          {value} <span className={css.count}>{screen.rows.filter(row=>row.at(-1)===value).length}</span>
        </button>)}
    </div>
    <div className={css.filters}>
      <input type="search" aria-label="Search records" placeholder={"Search by " + screen.columns.slice(0, 2).join(" or ").toLowerCase()}
        value={search} onChange={event => setSearch(event.target.value)} />
      <button onClick={() => setReverse(!reverse)}>{reverse ? "Original order" : "Reverse order"}</button>
    </div>
    {rows.length ? <DataTable label={screen.title} rows={rows} columns={columns} rowKey={row => row[0]!} /> :
      <EmptyState title="No matching records"><button onClick={() => { setSearch(""); setFilter(""); }}>Clear filters</button></EmptyState>}
  </Panel>;
}

function Board({ screen, inspect }: Props & { inspect: Inspect }) {
  const schedule = screen.kind === "Schedule";
  const col = schedule ? 2 : 3;
  return <div className={css.lanes}>
    {Array.from(new Set(screen.rows.map(row => row[col]!))).map(name => {
      const items = screen.rows.filter(row => row[col] === name);
      return <section className={css.lane} key={name}>
        <Toolbar><h2>{name}</h2><span className={css.count}>{items.length}</span></Toolbar>
        {items.map(row => <Panel key={row[0]}>
          <InspectButton row={row} inspect={inspect} />
          <Facts items={details(screen, row).filter((_, i) => i !== 0 && i !== col)} />
          <button disabled>{screen.action}</button>
        </Panel>)}
      </section>;
    })}
  </div>;
}

function Review({ screen }: Props) {
  const [selected, setSelected] = useState(0);
  const [note, setNote] = useState("");
  const row = screen.rows[selected]!;
  return <div className={css.split}>
    <Panel>
      <Toolbar><h2>{screen.columns[0]} details</h2><StatusBadge tone={tone(row.at(-1)!)}>{row.at(-1)}</StatusBadge></Toolbar>
      <div className={css.choices}>
        {screen.rows.map((item, index) => <button key={item[0]} aria-pressed={index === selected}
          onClick={() => { setSelected(index); setNote(""); }}>{item[0]}</button>)}
      </div>
      <div className={css.subject}><strong>{row[0]}</strong><span>{screen.columns[0]}</span></div>
      <Facts items={details(screen, row).slice(1)} />
      {screen.kind === "Review" && <label>Review note
        <textarea maxLength={240} rows={4} value={note} placeholder="Record the reason for this decision"
          onChange={e => setNote(e.target.value)} /></label>}
    </Panel>
    <Panel><h2>{screen.kind === "Review" ? "Decision" : "Next step"}</h2>
      <p>{screen.exception}.</p><button data-variant="primary" disabled>{screen.action}</button>
      <small>Requires authorized access as {screen.actor.toLowerCase()}.</small>
    </Panel>
  </div>;
}

function Editor({ screen }: Props) {
  const [fields, setFields] = useState(screen.rows[0]!);
  const [checked, setChecked] = useState(false);
  const invalid = fields.some(value => !value.trim());
  return <div className={css.split}>
    <Panel><h2>{screen.columns[0]} details</h2>
      <form className={css.form} onSubmit={e => { e.preventDefault(); setChecked(true); }}>
        {screen.columns.map((label, i) => <label key={label}>{label}
          <input required maxLength={80} inputMode={["Quantity","Units","Amount"].includes(label) ? "decimal" : "text"} value={fields[i]} aria-invalid={checked && !fields[i]?.trim()}
            onChange={e => { setChecked(false); setFields(fields.map((field, j) => i === j ? e.target.value : field)); }} />
        </label>)}
        <Toolbar><button type="button" onClick={() => { setFields(screen.rows[0]!); setChecked(false); }}>Reset</button>
          <button type="submit" data-variant="primary">Check draft</button></Toolbar>
      </form>
    </Panel>
    <Panel><h2>Review draft</h2><Facts items={details(screen, fields)} />
      {checked && <p role="status">{invalid ? "Complete all fields." : "All sample fields filled. No changes submitted."}</p>}
      <button disabled>{screen.action}</button>
    </Panel>
  </div>;
}

function Register({ screen }: Props) {
  const [cart, setCart] = useState(screen.rows.map(row => Number(row[2])));
  const total = screen.rows.reduce((sum, row, i) => sum + Number(row[3]) * cart[i]!, 0);
  return <div className={css.split}>
    <Panel><h2>Items</h2>
      <div className={css.tiles}>{screen.rows.map((item, i) =>
        <button key={item[1]} onClick={() => setCart(cart.map((n, index) => index === i ? n + 1 : n))}>
          <Icon name="box" /><strong>{item[0]}</strong><span>{item[1]} / {money(Number(item[3]))}</span>
        </button>)}</div>
    </Panel>
    <Panel>
      <Toolbar><h2>Current cart</h2><button onClick={() => setCart(cart.map(() => 0))}>Clear</button></Toolbar>
      {screen.rows.map((row, i) => !cart[i] ? null : <Toolbar key={row[1]}>
        <span>{row[0]} &times; {cart[i]}</span><strong>{money(Number(row[3]) * cart[i]!)}</strong>
        <button aria-label={"Remove one " + row[0]} onClick={() => setCart(cart.map((n, index) => i === index ? n - 1 : n))}>&minus;</button>
      </Toolbar>)}
      {!total && <p>Choose an item to start a cart.</p>}
      <Toolbar><strong>Subtotal</strong><strong aria-live="polite">{money(total)}</strong></Toolbar>
      <button data-variant="primary" disabled>{screen.action}</button>
    </Panel>
  </div>;
}

function Overview({ screen, inspect }: Props & { inspect: Inspect }) {
  const [branch, setBranch] = useState("");
  const rows = screen.rows.filter(r => !branch || r[0] === branch);
  const current = rows.filter(row => row[3] === "Current");
  const total = (i: number) => current.reduce((sum, r) => sum + Number(r[i]), 0);
  const max = Math.max(...screen.rows.map(r => Number(r[2])));
  return <div className={css.stack}>
    <Toolbar>
      <span>1-7 December / Sample week</span>
      <select aria-label="Report branch" value={branch} onChange={event => setBranch(event.target.value)}>
        <option value="">All branches</option>{screen.rows.map(row => <option key={row[0]}>{row[0]}</option>)}
      </select>
    </Toolbar>
    <div className={css.totals}>
      {[["Net sales", current.length ? money(total(2)) : "Unavailable"], ["Orders", current.length ? number(total(1)) : "Unavailable"],
        ["Average order", total(1) ? money(total(2) / total(1)) : "Unavailable"], ["Current branches", current.length + " of " + rows.length]]
        .map(([label, value]) => <Panel key={label}><h2>{label}</h2><strong>{value}</strong></Panel>)}
    </div>
    <div className={css.split}>
      <Panel><h2>Net sales by branch</h2>
        {current.map(row => <div className={css.bar} key={row[0]}>
          <Toolbar><InspectButton row={row} inspect={inspect} /><strong>{money(Number(row[2]))}</strong></Toolbar>
          <meter aria-label={row[0] + " net sales"} min={0} max={max} value={row[2]} />
        </div>)}
        {!current.length && <p>Waiting for a current report.</p>}
      </Panel>
      <Panel><h2>Report freshness</h2>
        {rows.map(row => <Toolbar key={row[0]}><span>{row[0]}</span><StatusBadge tone={tone(row[3]!)}>{row[3]}</StatusBadge></Toolbar>)}
        <small>Delayed branches are excluded from all totals.</small>
      </Panel>
    </div>
  </div>;
}

function Report({ screen, inspect }: Props & { inspect: Inspect }) {
  const [selection, select] = useState(0);
  const item = screen.rows[selection]!;
  const usage = screen.columns[1] === "Used";
  const contribution = screen.columns[1] === "Sales";
  const requests = screen.columns[1] === "Requests";
  return <div className={css.split}>
    <Panel>
      <Toolbar><h2>{screen.columns[0]} breakdown</h2><span className={css.count}>{screen.rows.length}</span></Toolbar>
      {screen.rows.map((row, i) => {
        const [key, one, two, status] = row;
        const amount = Number(one), comparison = Number(two);
        return <div key={key} className={css.bar}>
          <Toolbar><button aria-pressed={selection === i} onClick={() => select(i)}>{key}</button>
            <StatusBadge tone={tone(status!)}>{status}</StatusBadge></Toolbar>
          {usage && <><span>{one} of {two} used</span><meter aria-label={key + " usage"} min={0} max={comparison} value={amount} /></>}
          {requests && <><span>{two} rejected of {one} requests</span>
            <meter aria-label={key + " rejected requests"} min={0} max={amount} value={comparison} /></>}
          {contribution && <span>{status === "Complete" ? money(amount - comparison) + " contribution" : "Incomplete costs. Contribution unavailable."}</span>}
          {!usage && !requests && !contribution && <span>{one} / Updated {two}</span>}
        </div>;
      })}
    </Panel>
    <Panel>
      <h2>{item[0]}</h2>
      <Facts items={details(screen, item)} />
      <p>{screen.exception}.</p>
      <button onClick={() => inspect(item)}>Inspect sample</button>
      <button disabled data-variant="primary">{screen.action}</button>
    </Panel>
  </div>;
}

export function ScreenBody({ screen }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [row, setRow] = useState<Row>();
  function inspect(item: Row) { setRow(item); modal.current?.showModal(); }
  const props = { screen, inspect };
  let body: ReactNode;
  switch (screen.kind) {
    case "Report": body = <Report {...props} />; break;
    case "Overview": body = <Overview {...props} />; break;
    case "Schedule":
    case "Board": body = <Board {...props} />; break;
    case "Form": body = <Editor screen={screen} />; break;
    case "Record":
    case "Review": body = <Review screen={screen} />; break;
    case "Register": body = <Register screen={screen} />; break;
    default: body = <Directory {...props} />;
  }
  return <>
    {body}
    <dialog className={css.detail} ref={modal} aria-label="Sample record">
      <Toolbar><h2>{row?.[0]}</h2><button aria-label="Close record" onClick={() => modal.current?.close()}><Icon name="close" /></button></Toolbar>
      {row && <Facts items={details(screen, row)} />}
      <p>{screen.exception}.</p>
      <button disabled data-variant="primary">{screen.action}</button>
    </dialog>
  </>;
}
