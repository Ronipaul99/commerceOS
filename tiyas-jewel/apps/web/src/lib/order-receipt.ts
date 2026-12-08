import { orderStatusCodeSchema, type OrderView } from "@tiyas/shared";
import { formatINR } from "./money";

type ReceiptAssets = { logo?: string; statusUrl?: string; qr?: string };

const escape = (value: string | number) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );

const units = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];
const groups = [
  [100000, "lakh"],
  [1000, "thousand"],
  [100, "hundred"],
] as const;

function inWords(value: number): string {
  for (const [size, label] of groups) {
    if (value >= size) {
      const remainder = value % size;
      return [
        inWords(Math.floor(value / size)),
        label,
        remainder ? inWords(remainder) : "",
      ]
        .filter(Boolean)
        .join(" ");
    }
  }
  if (value < 20) return units[value]!;
  return [tens[Math.floor(value / 10)], value % 10 ? units[value % 10] : ""]
    .filter(Boolean)
    .join("-");
}

function amountInWords(paise: number) {
  const rupees = Math.floor(paise / 100);
  const remainder = paise % 100;
  return `${inWords(rupees)} ${rupees === 1 ? "rupee" : "rupees"}${remainder ? ` and ${inWords(remainder)} ${remainder === 1 ? "paisa" : "paise"}` : ""} only`;
}

function imageData(value: string | undefined, format: "webp" | "png") {
  const prefix = `data:image/${format};base64,`;
  return value?.startsWith(prefix) &&
    /^[A-Za-z0-9+/]+=*$/.test(value.slice(prefix.length))
    ? value
    : "";
}

const money = (paise: number) => escape(formatINR(paise));
const totalRow = (label: string, paise: number) =>
  `<div><dt>${escape(label)}</dt><dd>${paise < 0 ? "−" : ""}${money(Math.abs(paise))}</dd></div>`;

/** Generates a printable order receipt from checkout snapshots and the supplier profile. */
export function createOrderReceipt(
  order: OrderView,
  assets: ReceiptAssets = {},
) {
  if (!order.accepted) throw new Error("Only accepted orders have a receipt.");
  const supplier = order.receiptSupplier;
  const logo = imageData(assets.logo, "webp");
  const qr = imageData(assets.qr, "png");
  const link =
    assets.statusUrl && URL.canParse(assets.statusUrl)
      ? new URL(assets.statusUrl)
      : null;
  const statusUrl =
    link &&
    ["https:", "http:"].includes(link.protocol) &&
    link.pathname === "/order-status" &&
    orderStatusCodeSchema.safeParse(link.hash.slice(1)).success &&
    !link.search &&
    !link.username &&
    !link.password
      ? escape(link.href)
      : "";
  const date = order.createdAt
    ? new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      }).format(new Date(order.createdAt)) + " IST"
    : "";
  const payment =
    order.paymentMethod === "COD"
      ? "Cash on delivery · payment due on delivery"
      : order.paymentAdapter === "development"
        ? "Development payment · no money collected"
        : "Online payment verified";
  const address = [
    order.address.line1,
    order.address.line2,
    order.address.landmark,
    `${order.address.city}, ${order.address.state} ${order.address.pinCode}`,
    "India",
    `+91 ${order.customer.mobile}`,
    order.customer.email,
  ]
    .filter(Boolean)
    .map(escape)
    .join("<br>");
  const rows = order.items
    .map((item) => {
      const discount = item.discountPaise ?? 0;
      return `<tr>
        <th scope="row">${escape(item.name)}${item.variant ? `<small>${escape(item.variant)}</small>` : ""}${item.sku ? `<small>SKU ${escape(item.sku)}</small>` : ""}</th>
        <td>${item.quantity}</td>
        <td>${money(item.unitPricePaise)}</td>
        <td>${discount ? money(discount) : "—"}</td>
        <td>${money(item.lineTotalPaise - discount)}</td>
      </tr>`;
    })
    .join("");
  const taxName = supplier?.gstin ? "GST" : "Tax";
  const taxLabel = `${taxName} (${order.taxBps / 100}%${order.taxMode === "inclusive" ? ", included" : ""})`;
  const taxablePaise =
    order.subtotalPaise -
    order.discountPaise -
    (order.taxMode === "inclusive" ? order.taxPaise : 0);
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Tiyas Jewel · ${escape(order.orderNumber)}</title>
<style>
  :root {
    color-scheme: light;
    --text-size: clamp(13px, 3.65vw, 26px);
    --spacing: clamp(10px, 2.65vw, 19px);
    --rule: clamp(1px, .28vw, 2px);
  }
  * { box-sizing: border-box; }
  body { margin: 0; color: #0a0a0a; background: #080808; font: var(--text-size)/1.22 Arial, Helvetica, sans-serif; }
  main {
    position: relative;
    width: min(100% - 12px, 710px);
    margin-inline: auto;
    background: #fff;
    padding: clamp(23px, 5.3vw, 38px) clamp(14px, 4.2vw, 30px) clamp(19px, 3.5vw, 25px);
  }
  main::before, main::after {
    position: absolute;
    inset-inline: 0;
    height: 8px;
    content: "";
    background: conic-gradient(from 135deg at 50% 0%, transparent 90deg, #080808 0)
      0 0 / 16px 8px repeat-x;
    pointer-events: none;
  }
  main::before { top: 0; }
  main::after { bottom: 0; transform: rotate(180deg); }
  h1, h2, p, dl, dd { margin: 0; }
  header, .title, .tracking, footer, .print-controls { text-align: center; }
  header { padding-bottom: calc(var(--spacing) * 1.45); }
  header img { display: block; width: 87%; height: auto; margin: 0 auto 13px; filter: brightness(0); }
  .wordmark { font: 700 clamp(27px, 7vw, 49px)/1.15 Georgia, serif; margin-bottom: 13px; }
  .supplier, dd, address { overflow-wrap: anywhere; }
  .supplier .gstin { font-variant-numeric: tabular-nums; }
  .title { border-block: var(--rule) dashed; padding-block: calc(var(--spacing) * .83); }
  h1 { font-size: 1.98em; line-height: 1.06; font-weight: 900; letter-spacing: .035em; text-transform: uppercase; }
  h2 { font-size: 1.41em; line-height: 1.1; }
  .meta { padding: calc(var(--spacing) * .8) 4px var(--spacing); border-bottom: var(--rule) dashed; }
  .meta div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.78fr); gap: 8px; padding-block: 1px; }
  .meta dt, .totals dt, .summary strong { font-weight: 750; }
  .meta dd, .totals dd { text-align: right; font-variant-numeric: tabular-nums; }
  .meta address { font: inherit; }
  .meta .delivery { font-size: .82em; padding-top: 5px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: .97em; }
  th, td { padding: calc(var(--spacing) * .65) 3px; vertical-align: top; text-align: right; overflow-wrap: anywhere; }
  th:first-child { text-align: left; padding-left: 2px; }
  thead { border-bottom: var(--rule) solid; }
  thead th { font-weight: 750; }
  tbody th { font-weight: 400; }
  tbody small { display: block; font-size: .67em; }
  td { font-variant-numeric: tabular-nums; }
  .totals { border-top: var(--rule) solid; padding-top: calc(var(--spacing) * .62); }
  .totals div, .summary .quantity { display: flex; justify-content: space-between; gap: 10px; padding: 2px 4px; }
  .totals .grand-total { margin-top: calc(var(--spacing) * .4); padding-top: calc(var(--spacing) * .55); border-top: var(--rule) solid; font-size: 1.45em; font-weight: 800; }
  .summary { margin-top: var(--spacing); padding: var(--spacing) 4px; border-top: var(--rule) dashed; }
  .summary .quantity { padding-inline: 0; margin-bottom: .37em; font-weight: 750; }
  .amount-words { margin-top: 4px; }
  .amount-words::first-letter { text-transform: uppercase; }
  .tracking { border-block: var(--rule) dashed; padding: calc(var(--spacing) * .9) 0; break-inside: avoid; }
  .tracking img { display: block; width: min(66%, 420px); height: auto; margin: 2px auto 0; }
  .tracking .address { display: inline-block; font: 700 .81em/1.2 ui-monospace, Consolas, monospace; color: inherit; overflow-wrap: anywhere; text-underline-offset: 3px; }
  .document-note { border-bottom: var(--rule) dashed; padding: calc(var(--spacing) * .7) 4px; font-size: .86em; }
  footer { padding-top: calc(var(--spacing) * .8); }
  footer p { font-size: 1.22em; font-weight: 750; font-style: italic; }
  button { border: 1px solid #fff; border-radius: 4px; background: #080808; color: #fff; cursor: pointer; font: 600 15px Arial, sans-serif; padding: 9px 16px; margin: 15px; }
  @media (max-width: 430px) {
    main { width: calc(100% - 8px); padding-inline: 10px; }
    th, td { padding-inline: 2px; }
  }
  @page { margin: 11mm; }
  @media print {
    :root { --text-size: 13px; --spacing: 11px; --rule: 1px; }
    body { background: #fff; }
    main { width: 100%; max-width: 146mm; padding: 0; }
    main::before, main::after, .print-controls { display: none; }
    header img { width: 72mm; margin-bottom: 6px; }
    tr, header, .meta, .totals, .summary, footer { break-inside: avoid; }
    thead { display: table-header-group; }
    .tracking img { width: 44mm; }
  }
</style>
</head>
<body>
<main>
  <header>
    ${logo ? `<img src="${logo}" alt="Tiyas Jewel">` : '<p class="wordmark">TIYAS JEWEL</p>'}
    <div class="supplier">
      ${supplier?.name ? `<p><strong>${escape(supplier.name)}</strong></p>` : ""}
      ${supplier?.address ? `<p>${escape(supplier.address).replace(/\r?\n/g, "<br>")}</p>` : ""}
      ${supplier?.phone ? `<p>Phone: ${escape(supplier.phone)}</p>` : ""}
      ${supplier?.email ? `<p>Email: ${escape(supplier.email)}</p>` : ""}
      ${supplier?.gstin ? `<p class="gstin">GSTIN: ${escape(supplier.gstin)}</p>` : ""}
    </div>
  </header>
  <section class="title"><h1>Order receipt</h1></section>
  <dl class="meta" aria-label="Order details">
    <div><dt>Order No:</dt><dd>${escape(order.orderNumber)}</dd></div>
    ${date ? `<div><dt>Date:</dt><dd>${escape(date)}</dd></div>` : ""}
    <div><dt>Payment:</dt><dd>${escape(payment)}</dd></div>
    <div><dt>Customer:</dt><dd>${escape(order.customer.fullName)}</dd></div>
    <div class="delivery"><dt>Delivery address:</dt><dd><address>${address}</address></dd></div>
  </dl>
  <table aria-label="Order items">
    <colgroup><col style="width:32%"><col style="width:8%"><col style="width:21%"><col style="width:17%"><col style="width:22%"></colgroup>
    <thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col">Rate</th><th scope="col">Disc</th><th scope="col">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <dl class="totals">
    ${totalRow("Subtotal:", order.subtotalPaise)}
    ${totalRow("Discount:", -order.discountPaise)}
    ${order.shippingPaise ? totalRow("Shipping:", order.shippingPaise) : ""}
    ${order.taxBps > 0 ? totalRow("Taxable Amount:", taxablePaise) : ""}
    ${totalRow(`${taxLabel}:`, order.taxPaise)}
    <div class="grand-total"><dt>Grand Total:</dt><dd>${money(order.totalPaise)}</dd></div>
  </dl>
  <section class="summary" aria-label="Total in words">
    <p class="quantity"><strong>Total Items:</strong> <span>${order.items.reduce((sum, item) => sum + item.quantity, 0)}</span></p>
    <p><strong>Amount in words:</strong></p>
    <p class="amount-words">${escape(amountInWords(order.totalPaise))}</p>
  </section>
  ${
    statusUrl
      ? `<section class="tracking">
    <h2>${qr ? "Scan to view your order" : "View your order status"}</h2>
    ${qr ? `<img src="${qr}" width="372" height="372" alt="QR code for order status">` : ""}
    <a class="address" href="${statusUrl}" rel="noreferrer" aria-label="Open order status">${statusUrl.replace(/^https?:\/\//, "")}</a>
  </section>`
      : ""
  }
  <p class="document-note">Not a tax invoice</p>
  <footer><p>Thank you for shopping with us!</p></footer>
</main>
<div class="print-controls"><button type="button" onclick="window.print()">Print or save as PDF</button></div>
</body>
</html>`;
}
