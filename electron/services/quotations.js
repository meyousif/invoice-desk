"use strict";
// Quotations: same layout as an invoice, own number (Q-1001), no expiry date,
// no payments and no customer signature. "Convert to Invoice" copies everything into a new invoice.

const { AppError, invalid } = require("../errors");
const v = require("../validate");
const { likePattern } = require("./customers");
const { cleanDocument, commonFields, describe } = require("./documentRules");
const { createDocumentStore } = require("./documentStore");
const { diff } = require("./audit");

const PREFIX = "Q-";
const quoteLabel = (n) => `${PREFIX}${n}`;

/** "Q-1001", "q1001" or "1001" -> 1001; null if it is not a quotation number. */
function parseQuoteNumber(text) {
  const m = /^\s*q-?\s*(\d{1,9})\s*$/i.exec(String(text || ""));
  return m ? Number(m[1]) : null;
}

/** open | converted | cancelled. A quotation never expires by date. */
const quoteStatus = (row) => row.status;

function createQuotations(db, audit, settings, customers, invoices, now = () => Date.now()) {
  const iso = () => new Date(now()).toISOString();
  const today = () => {
    const d = new Date(now());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const store = createDocumentStore(db, settings, customers, "quotation");
  const cur = () => settings.getAll().currencySymbol;

  function nextNumber() {
    const highest = db.get("SELECT MAX(number) AS n FROM quotations").n || 0;
    return Math.max(Number(settings.get("nextQuotationNumber")) || 1, highest + 1);
  }

  function get(id) {
    const row = db.get("SELECT * FROM quotations WHERE id = ?", [v.id(id, "Quotation")]);
    if (!row) throw new AppError("NOT_FOUND", "This quotation no longer exists.");
    const inv = row.converted_invoice_id ? db.get("SELECT id, number FROM invoices WHERE id = ?", [row.converted_invoice_id]) : null;
    return {
      kind: "quotation",
      ...commonFields(row),
      label: quoteLabel(row.number),
      date: row.quote_date,
      status: quoteStatus(row),
      convertedInvoice: inv ? { id: inv.id, number: inv.number } : null,
      items: store.readItems(row.id),
    };
  }

  function cleanQuote(data) {
    return cleanDocument(data); // any old "Valid until" value sent along is ignored
  }

  function create(actorId, doc, { canEditCustomers }) {
    const number = nextNumber();
    const customerId = store.linkCustomer(actorId, doc, { canEditCustomers });
    const t = iso();
    const { id } = db.run(
      `INSERT INTO quotations (number, quote_date, valid_until, customer_id, bill_name, bill_company, bill_phone, bill_email,
        bill_address, ship_to, notes, subtotal_cents, discount_cents, total_cents, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [number, doc.date, doc.date, customerId, doc.bill.name, doc.bill.company, doc.bill.phone, doc.bill.email,
        doc.bill.address, doc.shipTo, doc.notes, doc.subtotalCents, doc.discountCents, doc.totalCents, actorId, t, t]
    );
    store.writeItems(id, doc.items);
    store.writeSignature(id, doc, null);
    settings.setRaw("nextQuotationNumber", number + 1);
    const after = describe(doc, cur(), { "Quotation #": quoteLabel(number) });
    audit.write(actorId, "quotation.created", quoteLabel(number), { entityType: "quotation", entityId: id, changes: diff({}, after) });
    return id;
  }

  function requireOpen(q) {
    if (q.status === "cancelled") throw invalid(`Quotation ${q.label} is cancelled, so it cannot be changed.`);
    if (q.status === "converted") throw invalid(`Quotation ${q.label} was already turned into invoice #${q.convertedInvoice?.number}.`);
  }

  function update(actorId, id, doc, { canEditCustomers }) {
    const existing = get(id);
    requireOpen(existing);
    const customerId = store.linkCustomer(actorId, doc, { canEditCustomers });
    db.run(
      `UPDATE quotations SET quote_date = ?, valid_until = ?, customer_id = ?, bill_name = ?, bill_company = ?, bill_phone = ?,
        bill_email = ?, bill_address = ?, ship_to = ?, notes = ?, subtotal_cents = ?, discount_cents = ?, total_cents = ?,
        updated_at = ? WHERE id = ?`,
      [doc.date, doc.date, customerId, doc.bill.name, doc.bill.company, doc.bill.phone, doc.bill.email, doc.bill.address,
        doc.shipTo, doc.notes, doc.subtotalCents, doc.discountCents, doc.totalCents, iso(), existing.id]
    );
    store.writeItems(existing.id, doc.items);
    store.writeSignature(existing.id, doc, existing);
    const changes = diff(describe(existing, cur()), describe(doc, cur()));
    audit.write(actorId, "quotation.edited", existing.label, { entityType: "quotation", entityId: existing.id, changes });
    return existing.id;
  }

  return {
    get,
    nextNumber,

    save(actorId, data, { canEditCustomers = false } = {}) {
      const doc = cleanQuote(data);
      const id = db.transaction(() =>
        data.id ? update(actorId, v.id(data.id, "Quotation"), doc, { canEditCustomers }) : create(actorId, doc, { canEditCustomers })
      );
      return get(id);
    },

    /** Makes a new invoice (dated today) with every detail copied. A quotation can be converted once. */
    convertToInvoice(actorId, id) {
      return db.transaction(() => {
        const q = get(id);
        requireOpen(q);
        const doc = {
          date: today(),
          customerId: q.customerId && db.get("SELECT id FROM customers WHERE id = ?", [q.customerId]) ? q.customerId : null,
          bill: { ...q.bill },
          shipTo: q.shipTo,
          notes: q.notes,
          updateCustomer: false,
          items: q.items,
          sign: { companySignatureSource: q.companySignatureSource, companySignature: q.companySignature },
          subtotalCents: q.subtotalCents,
          discountCents: q.discountCents,
          totalCents: q.totalCents,
        };
        const invoiceId = invoices.create(actorId, doc, { fromQuotationId: q.id, keepSignature: q });
        const inv = invoices.get(invoiceId);
        db.run("UPDATE quotations SET status = 'converted', converted_invoice_id = ?, updated_at = ? WHERE id = ?", [invoiceId, iso(), q.id]);
        audit.write(actorId, "quotation.converted", `${q.label} → invoice #${inv.number}`, {
          entityType: "quotation",
          entityId: q.id,
          changes: [{ field: "Status", from: "Open", to: `Converted to invoice #${inv.number}` }],
        });
        audit.write(actorId, "invoice.from_quotation", `#${inv.number} from ${q.label}`, { entityType: "invoice", entityId: invoiceId });
        return inv;
      });
    },

    cancel(actorId, id, reason) {
      const r = v.text(reason, "Reason", { max: 300 });
      if (r.length < 3) throw invalid("Please write why the quotation is cancelled.");
      return db.transaction(() => {
        const q = get(id);
        requireOpen(q);
        db.run("UPDATE quotations SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", [
          iso(), actorId, r, iso(), q.id,
        ]);
        audit.write(actorId, "quotation.cancelled", q.label, {
          entityType: "quotation",
          entityId: q.id,
          changes: [{ field: "Status", from: "Open", to: "Cancelled" }, { field: "Reason", from: "", to: r }],
        });
        return get(q.id);
      });
    },

    list(search = "") {
      const s = v.text(search, "Search", { max: 100 });
      let where = "";
      let params = [];
      if (s) {
        const like = likePattern(s.replace(/^q-?/i, ""));
        const likeAll = likePattern(s);
        where = `WHERE CAST(q.number AS TEXT) LIKE ? ESCAPE '\\' OR q.bill_name LIKE ? ESCAPE '\\' OR q.bill_company LIKE ? ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM quotation_items it WHERE it.quotation_id = q.id AND it.description LIKE ? ESCAPE '\\')`;
        params = [like, likeAll, likeAll, likeAll];
      }
      return db
        .all(
          `SELECT q.id, q.number, q.quote_date, q.bill_name, q.bill_company, q.total_cents, q.status, i.number AS invoice_number
           FROM quotations q LEFT JOIN invoices i ON i.id = q.converted_invoice_id
           ${where} ORDER BY q.number DESC LIMIT 1000`,
          params
        )
        .map((r) => ({
          id: r.id,
          number: r.number,
          label: quoteLabel(r.number),
          date: r.quote_date,
          customerName: r.bill_name,
          company: r.bill_company,
          totalCents: r.total_cents,
          status: quoteStatus(r),
          invoiceNumber: r.invoice_number,
        }));
    },

    idForNumber(number) {
      const row = db.get("SELECT id FROM quotations WHERE number = ?", [number]);
      return row ? row.id : null;
    },
  };
}

module.exports = { createQuotations, parseQuoteNumber, quoteLabel };
