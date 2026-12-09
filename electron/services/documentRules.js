"use strict";
// Rules shared by invoices and quotations: item lines, discounts, totals, the customer box,
// the optional company signature, and how a saved document is described in the history log.

const { invalid } = require("../errors");
const v = require("../validate");
const { money } = require("../money");

const MAX_ITEMS = 200;
const DISCOUNT_TYPES = ["percent", "amount"];
const COMPANY_SIGNATURE_SOURCES = ["none", "saved", "drawn"];

/**
 * One line: gross = qty x price; discount = that percent of gross, or a fixed amount;
 * total = gross - discount. All amounts are in paisa/cents (whole numbers).
 */
function lineAmounts(qty, priceCents, discountType, discountPercent, discountAmountCents) {
  const grossCents = Math.round(qty * priceCents);
  const discountCents = discountType === "percent" ? Math.round((grossCents * discountPercent) / 100) : discountAmountCents;
  return { grossCents, discountCents, totalCents: grossCents - discountCents };
}

function cleanDiscount(raw, row) {
  const type = raw.discountType === undefined || raw.discountType === "" ? "amount" : raw.discountType;
  if (!DISCOUNT_TYPES.includes(type)) throw invalid(`${row}: discount type is not valid.`);
  if (type === "percent") {
    const pct = v.quantity(raw.discount, `${row} discount %`);
    if (pct > 100) throw invalid(`${row}: discount % must be from 0 to 100.`);
    return { discountType: type, discountPercent: pct, discountAmountCents: 0 };
  }
  return { discountType: type, discountPercent: 0, discountAmountCents: v.moneyToCents(raw.discount, `${row} discount`) };
}

function cleanItems(items) {
  if (!Array.isArray(items)) throw invalid("Items are not valid.");
  if (items.length > MAX_ITEMS) throw invalid(`At most ${MAX_ITEMS} items are allowed.`);
  const out = [];
  items.forEach((raw, i) => {
    v.plainObject(raw, "Item");
    const row = `Item ${i + 1}`;
    const description = v.text(raw.description, `${row} description`, { max: 1000 });
    const terms = v.text(raw.terms, `${row} terms`, { max: 200 });
    const hasQty = String(raw.qty ?? "").trim() !== "";
    const hasPrice = String(raw.price ?? "").trim() !== "";
    if (!description && !terms && !hasPrice) return; // empty line: skip it
    if (!description) throw invalid(`${row}: please enter a description.`);
    const qty = hasQty ? v.quantity(raw.qty, `${row} quantity`) : 0;
    const priceCents = v.moneyToCents(raw.price, `${row} price per foot`);
    const d = cleanDiscount(raw, row);
    const amounts = lineAmounts(qty, priceCents, d.discountType, d.discountPercent, d.discountAmountCents);
    if (amounts.totalCents < 0) throw invalid(`${row}: the discount is more than the line amount.`);
    out.push({ description, qty, priceCents, discountType: d.discountType, discountPercent: d.discountPercent, ...amounts, terms });
  });
  if (!out.length) throw invalid("Please add at least one item.");
  return out;
}

/**
 * Company signature is optional: "none" = blank line; "saved" = copy of the one in Settings; "drawn" = drawn on this document.
 * The customer always signs the printed copy by hand, so nothing is stored for the customer box.
 */
function cleanSignature(data) {
  const source = data.companySignatureSource || "none";
  if (!COMPANY_SIGNATURE_SOURCES.includes(source)) throw invalid("Company signature choice is not valid.");
  const drawn = source === "drawn" ? v.signatureImage(data.companySignature, "Company signature") : "";
  if (source === "drawn" && !drawn) throw invalid("The company signature is empty. Sign again or remove it.");
  return { companySignatureSource: source, companySignature: drawn };
}

/** The parts every invoice and quotation has. Totals are always worked out here, never trusted from the window. */
function cleanDocument(data) {
  v.plainObject(data, "Document");
  const bill = v.plainObject(data.bill || {}, "Customer");
  const doc = {
    date: v.isoDate(data.date, "Date"),
    customerId: data.customerId ? v.id(data.customerId, "Customer") : null,
    bill: {
      name: v.text(bill.name, "Customer name", { max: 120 }),
      company: v.text(bill.company, "Company", { max: 120 }),
      phone: v.text(bill.phone, "Phone", { max: 60 }),
      email: v.text(bill.email, "Email", { max: 120 }),
      address: v.text(bill.address, "Address", { max: 400 }),
    },
    shipTo: v.text(data.shipTo, "Ship to", { max: 400 }),
    notes: v.text(data.notes, "Note", { max: 1000 }),
    updateCustomer: data.updateCustomer === true,
    items: cleanItems(data.items),
    sign: cleanSignature(data),
  };
  if (!doc.bill.name && !doc.bill.company) throw invalid("Please enter the customer's name or company.");
  doc.subtotalCents = doc.items.reduce((sum, it) => sum + it.grossCents, 0);
  doc.discountCents = doc.items.reduce((sum, it) => sum + it.discountCents, 0);
  doc.totalCents = doc.subtotalCents - doc.discountCents;
  return doc;
}

const toItem = (it) => ({
  description: it.description,
  qty: it.qty,
  priceCents: it.price_cents,
  grossCents: it.gross_cents,
  discountType: it.discount_type,
  discountPercent: it.discount_percent,
  discountCents: it.discount_cents,
  totalCents: it.total_cents,
  terms: it.terms,
});

/** Fields shared by both kinds when read back from the database. */
const commonFields = (row) => ({
  id: row.id,
  number: row.number,
  customerId: row.customer_id,
  bill: { name: row.bill_name, company: row.bill_company, phone: row.bill_phone, email: row.bill_email, address: row.bill_address },
  shipTo: row.ship_to,
  notes: row.notes,
  companySignatureSource: row.company_signature_source,
  companySignature: row.company_signature,
  subtotalCents: row.subtotal_cents,
  discountCents: row.discount_cents,
  totalCents: row.total_cents,
  cancelledAt: row.cancelled_at,
  cancelReason: row.cancel_reason,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const SIGNATURE_LABELS = { none: "None (blank line)", saved: "Saved company signature", drawn: "Signed on this document" };

function itemText(it, cur) {
  const qty = Number.isInteger(it.qty) ? it.qty : Math.round(it.qty * 1000) / 1000;
  const disc = !it.discountCents ? "no discount" : it.discountType === "percent" ? `${it.discountPercent}% off` : `${money(it.discountCents, cur)} off`;
  return [it.description, `${qty} ft × ${money(it.priceCents, cur)}`, disc, `= ${money(it.totalCents, cur)}`, it.terms ? `terms: ${it.terms}` : ""]
    .filter(Boolean)
    .join(" | ");
}

/** How a document looks in the history log: plain words, compared field by field when it is edited. */
function describe(doc, cur, extra = {}) {
  return {
    Date: doc.date,
    ...extra,
    "Customer name": doc.bill.name,
    Company: doc.bill.company,
    Phone: doc.bill.phone,
    Email: doc.bill.email,
    Address: doc.bill.address,
    "Ship to": doc.shipTo,
    Note: doc.notes,
    Items: doc.items.map((it, i) => `${i + 1}. ${itemText(it, cur)}`).join("\n"),
    Subtotal: money(doc.subtotalCents, cur),
    "Total discount": money(doc.discountCents, cur),
    "Grand total": money(doc.totalCents, cur),
    "Company signature": SIGNATURE_LABELS[doc.companySignatureSource ?? doc.sign?.companySignatureSource] || "",
  };
}

module.exports = { lineAmounts, cleanItems, cleanDocument, toItem, commonFields, describe, MAX_ITEMS };
