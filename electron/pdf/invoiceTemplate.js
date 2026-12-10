"use strict";
// Builds the printable page for an invoice or a quotation (A4).
// Orange (main colour) and dark grey (dark colour) come from Settings.
// Every value is escaped; the page runs with JavaScript turned off.

const { money } = require("../money");

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const br = (s) => esc(s).replace(/\r?\n/g, "<br>");
const colour = (x, fallback) => (/^#[0-9a-f]{6}$/i.test(x || "") ? x : fallback);

/** What the Discount column shows: "10%" or "Rs. 250", empty when there is no discount. */
function discountText(it, symbol) {
  if (!it.discountCents) return "";
  if (it.discountType === "percent") return `${Math.round(it.discountPercent * 100) / 100}%<br><span class="small">(${money(it.discountCents, symbol)})</span>`;
  return money(it.discountCents, symbol);
}

const qtyText = (q) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 1000) / 1000));

function usDate(iso) {
  const [y, m, d] = String(iso).split("-");
  return y && m && d ? `${m}/${d}/${y}` : esc(iso);
}

const billToLines = (b) => [b.name, b.company, b.address, b.phone, b.email].filter(Boolean);

const SIGNATURE_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const signatureImg = (src) => (SIGNATURE_RE.test(src || "") ? `<img class="sign-img" src="${esc(src)}" alt="">` : "");

/** Quotations only. Invoices carry no status badge: their payment status is shown inside the app, not on the PDF. */
const QUOTE_BADGES = {
  cancelled: ["CANCELLED", "badge-cancelled"],
  converted: ["ACCEPTED", "badge-accepted"],
};

const badgeFor = (doc) => (doc.kind === "quotation" ? QUOTE_BADGES[doc.status] || null : null);

/** Company box: blank unless a company signature was added. Customer box (invoices only): always blank, signed by hand. */
function signatureSection(doc, s) {
  const company = `<div class="sign-box">
      <div class="sign-area">${signatureImg(doc.companySignature)}</div>
      <div class="sign-line"></div>
      <div class="sign-label">Authorized Signature</div>
      <div class="sign-field">For: <span class="fill">${esc(s.companyName)}</span></div>
    </div>`;
  const customer = `<div class="sign-box">
      <div class="sign-area"></div>
      <div class="sign-line"></div>
      <div class="sign-label">Customer Signature</div>
      <div class="sign-field">Name: <span class="fill"></span></div>
      <div class="sign-field">Date: <span class="fill"></span></div>
    </div>`;
  return `<div class="signs">${company}${doc.kind === "invoice" ? customer : "<div></div>"}</div>`;
}

function totalsBox(doc, cur) {
  const lines = [
    `<div class="sum"><span>Subtotal</span><span>${money(doc.subtotalCents, cur)}</span></div>`,
    `<div class="sum"><span>Total Discount</span><span>${doc.discountCents ? "- " : ""}${money(doc.discountCents, cur)}</span></div>`,
    `<div class="grand"><span>GRAND TOTAL</span><strong>${money(doc.totalCents, cur)}</strong></div>`,
  ];
  if (doc.kind === "invoice") {
    lines.push(
      `<div class="sum paid"><span>Paid / Advance</span><span>${money(doc.paidCents, cur)}</span></div>`,
      `<div class="sum remaining"><span>Remaining</span><span>${money(doc.remainingCents, cur)}</span></div>`
    );
  }
  return `<div class="totals">${lines.join("")}</div>`;
}

function metaRows(doc) {
  const rows = doc.kind === "invoice"
    ? [["Invoice #", esc(doc.number)], ["Date", usDate(doc.date)]]
    : [["Quotation #", esc(doc.label)], ["Date", usDate(doc.date)]];
  return rows.map(([k, val]) => `<tr><th>${k}</th><td>${val}</td></tr>`).join("");
}

function itemRows(doc, cur) {
  return doc.items
    .map(
      (it, i) => `<tr>
        <td class="c muted">${i + 1}</td>
        <td>${br(it.description)}</td>
        <td class="r">${qtyText(it.qty)}</td>
        <td class="r">${money(it.priceCents, cur)}</td>
        <td class="r">${discountText(it, cur)}</td>
        <td class="r strong">${money(it.totalCents, cur)}</td>
        <td>${esc(it.terms)}</td>
      </tr>`
    )
    .join("");
}

function styles(orange, grey) {
  return `
  @page { size: A4; margin: 11mm 12mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Arial, Helvetica, sans-serif; font-size: 9.6pt; color: #222; line-height: 1.35;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { display: flex; flex-direction: column; min-height: 266mm; }
  .head { display: grid; grid-template-columns: 1fr auto; gap: 20px; align-items: start; }
  .brand { display: flex; gap: 14px; align-items: flex-start; }
  .brand img { max-width: 160px; max-height: 92px; object-fit: contain; border-radius: 6px; } /* keeps its own shape */
  .company-name { font-size: 15pt; font-weight: 700; color: ${grey}; margin-bottom: 2px; }
  .company-lines { font-size: 8.8pt; color: #555; }
  .doc-side { text-align: right; }
  .doc-title { font-size: 26pt; font-weight: 800; letter-spacing: 2px; color: ${orange}; line-height: 1; margin-bottom: 8px; }
  table { border-collapse: collapse; width: 100%; }
  table.meta { width: auto; margin-left: auto; }
  table.meta th { text-align: left; font-size: 8pt; font-weight: 600; color: #666; text-transform: uppercase; padding: 2px 12px 2px 0; }
  table.meta td { text-align: right; font-weight: 700; color: ${grey}; padding: 2px 0; }
  .badge { display: inline-block; margin-top: 8px; padding: 4px 14px; border-radius: 4px; font-weight: 800; font-size: 10pt; letter-spacing: 1.5px; border: 2px solid; }
  .badge-accepted { color: #1b7f3b; border-color: #1b7f3b; background: #e8f5ec; }
  .badge-cancelled { color: #555; border-color: #777; background: #eee; }
  .rule { height: 4px; background: ${orange}; margin: 12px 0 14px; border-radius: 2px; }
  .cancel-note { border: 1px solid #b3261e; background: #fdecea; color: #b3261e; padding: 6px 10px; margin-bottom: 12px; font-weight: 600; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .party { border: 1px solid #e3e3e3; border-radius: 4px; overflow: hidden; }
  .party h3 { margin: 0; background: ${grey}; color: #fff; font-size: 8pt; letter-spacing: 1px; text-transform: uppercase; padding: 4px 10px; }
  .party .body { padding: 7px 10px; min-height: 62px; }
  .party .body .first { font-weight: 700; color: ${grey}; }
  table.items { margin-top: 14px; }
  table.items th { background: ${grey}; color: #fff; font-size: 8pt; text-transform: uppercase; letter-spacing: .5px; text-align: left; padding: 6px 7px; }
  table.items th.r, table.items td.r { text-align: right; white-space: nowrap; }
  table.items th.c, table.items td.c { text-align: center; }
  table.items td { padding: 6px 7px; vertical-align: top; border-bottom: 1px solid #ececec; }
  table.items tbody tr:nth-child(even) td { background: #f7f7f7; }
  table.items tr { page-break-inside: avoid; }
  table.items tbody tr:last-child td { border-bottom: 2px solid ${grey}; }
  .strong { font-weight: 700; }
  .muted { color: #888; }
  .small { font-size: 7.8pt; color: #666; }
  .bottom { display: grid; grid-template-columns: 1fr 78mm; gap: 20px; margin-top: 12px; page-break-inside: avoid; }
  .notes h4 { margin: 0 0 3px; font-size: 8pt; text-transform: uppercase; color: ${orange}; letter-spacing: 1px; }
  .notes p { margin: 0; white-space: pre-wrap; color: #444; }
  .totals { background: #fff6ee; border: 1px solid ${orange}66; border-radius: 4px; padding: 8px 12px; }
  .sum { display: flex; justify-content: space-between; padding: 2.5px 0; }
  .grand { display: flex; justify-content: space-between; align-items: center; background: ${orange}; color: #fff;
           margin: 6px -12px; padding: 7px 12px; }
  .grand:last-child { margin-bottom: -8px; border-radius: 0 0 4px 4px; }
  .grand span { font-weight: 700; font-size: 9pt; letter-spacing: 1px; }
  .grand strong { font-size: 15pt; }
  .sum.remaining { font-weight: 800; font-size: 11.5pt; color: ${grey}; border-top: 1px solid ${orange}66; margin-top: 3px; padding-top: 5px; }
  .signs { margin-top: auto; padding-top: 22px; display: grid; grid-template-columns: 1fr 1fr; gap: 36px; page-break-inside: avoid; }
  .sign-box { border: 1px solid #ddd; border-top: 3px solid ${grey}; padding: 8px 12px 10px; border-radius: 0 0 4px 4px; }
  .sign-area { height: 54px; display: flex; align-items: flex-end; }
  .sign-img { max-height: 52px; max-width: 100%; object-fit: contain; }
  .sign-line { border-bottom: 1px solid #222; }
  .sign-label { font-size: 8pt; font-weight: 700; text-transform: uppercase; color: ${orange}; margin-top: 4px; letter-spacing: .5px; }
  .sign-field { display: flex; gap: 6px; margin-top: 7px; font-size: 9pt; }
  .sign-field .fill { flex: 1; border-bottom: 1px solid #999; min-height: 1.3em; }`;
}

function renderDocumentHtml(doc, s) {
  const orange = colour(s.accentColor, "#e8730c");
  const grey = colour(s.darkColor, "#3a3a3a");
  const cur = s.currencySymbol || "Rs. ";
  const shipTo = doc.shipTo || [doc.bill.company || doc.bill.name, doc.bill.address].filter(Boolean).join("\n");
  const logo = /^data:image\/(png|jpeg|svg\+xml);base64,/.test(s.logo || "") ? `<img src="${esc(s.logo)}" alt="">` : "";
  const contact = [s.companyPhone, s.companyEmail, s.companyWebsite].filter(Boolean).map(esc).join(" &nbsp;·&nbsp; ");
  const badge = badgeFor(doc);
  const title = doc.kind === "invoice" ? "INVOICE" : "QUOTATION";
  const bill = billToLines(doc.bill);

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${title} ${esc(doc.kind === "invoice" ? doc.number : doc.label)}</title>
<style>${styles(orange, grey)}</style></head>
<body><div class="page">
  <div class="head">
    <div class="brand">${logo}
      <div><div class="company-name">${esc(s.companyName)}</div>
        <div class="company-lines">${br(s.companyAddress)}${contact ? "<br>" + contact : ""}</div></div>
    </div>
    <div class="doc-side">
      <div class="doc-title">${title}</div>
      <table class="meta">${metaRows(doc)}</table>
      ${badge ? `<div class="badge ${badge[1]}">${badge[0]}</div>` : ""}
    </div>
  </div>
  <div class="rule"></div>
  ${doc.status === "cancelled" ? `<div class="cancel-note">This ${doc.kind} is CANCELLED${doc.cancelReason ? ": " + esc(doc.cancelReason) : ""}</div>` : ""}

  <div class="parties">
    <div class="party"><h3>Bill To</h3><div class="body">${bill.map((l, i) => (i === 0 ? `<span class="first">${br(l)}</span>` : br(l))).join("<br>")}</div></div>
    <div class="party"><h3>Ship To</h3><div class="body">${br(shipTo)}</div></div>
  </div>

  <table class="items">
    <thead><tr>
      <th class="c" style="width:5%">#</th><th style="width:31%">Description</th><th class="r">Qty (ft)</th><th class="r">Price per ft</th>
      <th class="r">Discount</th><th class="r">Total Amount</th><th>Terms</th>
    </tr></thead>
    <tbody>${itemRows(doc, cur)}</tbody>
  </table>

  <div class="bottom">
    <div class="notes">${doc.notes ? `<h4>Notes</h4><p>${esc(doc.notes)}</p>` : ""}</div>
    ${totalsBox(doc, cur)}
  </div>

  ${signatureSection(doc, s)}
</div></body></html>`;
}

/** Printed at the bottom of every page by Chromium (page numbers are filled in by the printer, not by a script). */
function footerHtml(s) {
  const text = [s.companyName, s.footerText].filter(Boolean).map(esc).join(" — ");
  return `<div style="width:100%; font-family: Arial, sans-serif; font-size:7.5pt; color:#777; padding:0 12mm; display:flex; justify-content:space-between;">
    <span>${text}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
}

module.exports = { renderDocumentHtml, footerHtml, esc, money };
