"use strict";
// Invoices, their payments, and cancelling (an invoice is never really deleted).

const { AppError, invalid } = require("../errors");
const v = require("../validate");
const { money } = require("../money");
const { likePattern } = require("./customers");
const { cleanDocument, commonFields, describe, lineAmounts, cleanItems } = require("./documentRules");
const { createDocumentStore } = require("./documentStore");
const { diff } = require("./audit");

const PAYMENT_METHODS = { cash: "Cash", bank: "Bank transfer", cheque: "Cheque" };

/** "unpaid" | "partial" | "paid" */
function paymentStatus(totalCents, paidCents) {
  if (paidCents >= totalCents) return "paid";
  return paidCents > 0 ? "partial" : "unpaid";
}

function cleanMethod(method) {
  if (!Object.prototype.hasOwnProperty.call(PAYMENT_METHODS, method)) throw invalid("Please choose how it was paid: cash, bank or cheque.");
  return method;
}

function cleanReason(reason, what) {
  const r = v.text(reason, "Reason", { max: 300 });
  if (r.length < 3) throw invalid(`Please write why the ${what} is cancelled.`);
  return r;
}

const PAID_SQL = "(SELECT COALESCE(SUM(p.amount_cents), 0) FROM payments p WHERE p.invoice_id = invoices.id AND p.cancelled_at = '')";

function createInvoices(db, audit, settings, customers, now = () => Date.now()) {
  const iso = () => new Date(now()).toISOString();
  const store = createDocumentStore(db, settings, customers, "invoice");
  const cur = () => settings.getAll().currencySymbol;

  /** The number the next new invoice will get: never lower than one above the highest used. */
  function nextNumber() {
    const highest = db.get("SELECT MAX(number) AS n FROM invoices").n || 0;
    return Math.max(Number(settings.get("nextInvoiceNumber")) || 1, highest + 1);
  }

  function readPayments(invoiceId) {
    return db
      .all(
        `SELECT p.*, u.display_name AS by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by
         WHERE p.invoice_id = ? ORDER BY p.paid_on, p.id`,
        [invoiceId]
      )
      .map((p) => ({
        id: p.id,
        date: p.paid_on,
        amountCents: p.amount_cents,
        method: p.method,
        methodLabel: PAYMENT_METHODS[p.method],
        note: p.note,
        recordedBy: p.by_name || "",
        recordedAt: p.created_at,
        cancelled: !!p.cancelled_at,
        cancelReason: p.cancel_reason,
      }));
  }

  function get(id) {
    const row = db.get(`SELECT invoices.*, ${PAID_SQL} AS paid_cents FROM invoices WHERE id = ?`, [v.id(id, "Invoice")]);
    if (!row) throw new AppError("NOT_FOUND", "This invoice no longer exists.");
    const quote = row.from_quotation_id ? db.get("SELECT id, number FROM quotations WHERE id = ?", [row.from_quotation_id]) : null;
    return {
      kind: "invoice",
      ...commonFields(row),
      date: row.invoice_date,
      status: row.status,
      paidCents: row.paid_cents,
      remainingCents: Math.max(row.total_cents - row.paid_cents, 0),
      paymentStatus: paymentStatus(row.total_cents, row.paid_cents),
      payments: readPayments(row.id),
      fromQuotation: quote ? { id: quote.id, number: quote.number } : null,
      items: store.readItems(row.id),
    };
  }

  function cleanAdvance(raw, date) {
    if (!raw || String(raw.amount ?? "").trim() === "") return null;
    v.plainObject(raw, "Paid / Advance");
    const amountCents = v.moneyToCents(raw.amount, "Paid / Advance");
    if (!amountCents) return null;
    return { date, amountCents, method: cleanMethod(raw.method || "cash"), note: v.text(raw.note || "Advance", "Note", { max: 200 }) };
  }

  function insertPayment(actorId, invoice, p) {
    const { id } = db.run(
      "INSERT INTO payments (invoice_id, paid_on, amount_cents, method, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [invoice.id, p.date, p.amountCents, p.method, p.note, actorId, iso()]
    );
    audit.write(actorId, "payment.added", `#${invoice.number}: ${money(p.amountCents, cur())} (${PAYMENT_METHODS[p.method]})`, {
      entityType: "invoice",
      entityId: invoice.id,
      changes: [
        { field: "Payment", from: "", to: `${money(p.amountCents, cur())} on ${p.date}, ${PAYMENT_METHODS[p.method]}${p.note ? ", " + p.note : ""}` },
        { field: "Paid", from: money(invoice.paidCents, cur()), to: money(invoice.paidCents + p.amountCents, cur()) },
        { field: "Remaining", from: money(invoice.remainingCents, cur()), to: money(Math.max(invoice.remainingCents - p.amountCents, 0), cur()) },
      ],
    });
    return id;
  }

  /** Used by quotations too ("Convert to Invoice"). Runs inside the caller's transaction. */
  function create(actorId, doc, { canEditCustomers = false, advance = null, fromQuotationId = null, keepSignature = null } = {}) {
    const number = nextNumber();
    const customerId = store.linkCustomer(actorId, doc, { canEditCustomers });
    if (advance && advance.amountCents > doc.totalCents) {
      throw invalid(`Paid / Advance (${money(advance.amountCents, cur())}) is more than the grand total (${money(doc.totalCents, cur())}).`);
    }
    const t = iso();
    const { id } = db.run(
      `INSERT INTO invoices (number, invoice_date, customer_id, bill_name, bill_company, bill_phone, bill_email, bill_address,
        ship_to, notes, subtotal_cents, discount_cents, total_cents, from_quotation_id, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [number, doc.date, customerId, doc.bill.name, doc.bill.company, doc.bill.phone, doc.bill.email, doc.bill.address,
        doc.shipTo, doc.notes, doc.subtotalCents, doc.discountCents, doc.totalCents, fromQuotationId, actorId, t, t]
    );
    store.writeItems(id, doc.items);
    store.writeSignature(id, doc, keepSignature);
    settings.setRaw("nextInvoiceNumber", number + 1);
    const after = describe(doc, cur(), { "Invoice #": String(number) });
    audit.write(actorId, "invoice.created", `#${number}`, { entityType: "invoice", entityId: id, changes: diff({}, after) });
    if (advance) insertPayment(actorId, get(id), advance);
    return id;
  }

  function requireActive(inv) {
    if (inv.status === "cancelled") throw invalid(`Invoice #${inv.number} is cancelled, so it cannot be changed.`);
  }

  function update(actorId, id, doc, { canEditCustomers }) {
    const existing = get(id);
    requireActive(existing);
    if (doc.totalCents < existing.paidCents) {
      throw invalid(`The grand total cannot be less than the amount already paid (${money(existing.paidCents, cur())}).`);
    }
    const customerId = store.linkCustomer(actorId, doc, { canEditCustomers });
    db.run(
      `UPDATE invoices SET invoice_date = ?, customer_id = ?, bill_name = ?, bill_company = ?, bill_phone = ?, bill_email = ?,
        bill_address = ?, ship_to = ?, notes = ?, subtotal_cents = ?, discount_cents = ?, total_cents = ?, updated_at = ?
        WHERE id = ?`,
      [doc.date, customerId, doc.bill.name, doc.bill.company, doc.bill.phone, doc.bill.email, doc.bill.address,
        doc.shipTo, doc.notes, doc.subtotalCents, doc.discountCents, doc.totalCents, iso(), existing.id]
    );
    store.writeItems(existing.id, doc.items);
    store.writeSignature(existing.id, doc, existing);
    const changes = diff(describe(existing, cur()), describe(doc, cur()));
    audit.write(actorId, "invoice.edited", `#${existing.number}`, { entityType: "invoice", entityId: existing.id, changes });
    return existing.id;
  }

  return {
    get,
    nextNumber,
    create,
    paymentStatus,

    /** Save a new invoice (no id) or changes to an existing one (with id; the caller checks the Admin permission). */
    save(actorId, data, { canEditCustomers = false } = {}) {
      const doc = cleanDocument(data);
      const savedId = db.transaction(() => {
        if (data.id) return update(actorId, v.id(data.id, "Invoice"), doc, { canEditCustomers });
        return create(actorId, doc, { canEditCustomers, advance: cleanAdvance(data.advance, doc.date) });
      });
      return get(savedId);
    },

    /** Record money received later. Remaining is worked out again from all payments. */
    addPayment(actorId, invoiceId, data) {
      v.plainObject(data, "Payment");
      const p = {
        date: v.isoDate(data.date, "Payment date"),
        amountCents: v.moneyToCents(data.amount, "Amount"),
        method: cleanMethod(data.method),
        note: v.text(data.note, "Note", { max: 200 }),
      };
      return db.transaction(() => {
        const inv = get(invoiceId);
        requireActive(inv);
        if (p.amountCents <= 0) throw invalid("Please enter the amount received.");
        if (inv.remainingCents <= 0) throw invalid(`Invoice #${inv.number} is already fully paid.`);
        if (p.amountCents > inv.remainingCents) {
          throw invalid(`This is more than the remaining ${money(inv.remainingCents, cur())}.`);
        }
        insertPayment(actorId, inv, p);
        return get(inv.id);
      });
    },

    /** A payment recorded by mistake is marked cancelled (kept in the record), never removed. */
    cancelPayment(actorId, paymentId, reason) {
      const r = cleanReason(reason, "payment");
      return db.transaction(() => {
        const p = db.get("SELECT * FROM payments WHERE id = ?", [v.id(paymentId, "Payment")]);
        if (!p) throw new AppError("NOT_FOUND", "This payment no longer exists.");
        if (p.cancelled_at) throw invalid("This payment is already cancelled.");
        const inv = get(p.invoice_id);
        requireActive(inv);
        db.run("UPDATE payments SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?", [iso(), actorId, r, p.id]);
        const after = get(inv.id);
        audit.write(actorId, "payment.cancelled", `#${inv.number}: ${money(p.amount_cents, cur())}`, {
          entityType: "invoice",
          entityId: inv.id,
          changes: [
            { field: "Payment", from: `${money(p.amount_cents, cur())} on ${p.paid_on}`, to: `Cancelled: ${r}` },
            { field: "Paid", from: money(inv.paidCents, cur()), to: money(after.paidCents, cur()) },
            { field: "Remaining", from: money(inv.remainingCents, cur()), to: money(after.remainingCents, cur()) },
          ],
        });
        return after;
      });
    },

    /** Never really deleted: marked "Cancelled" and kept in the record. */
    cancel(actorId, id, reason) {
      const r = cleanReason(reason, "invoice");
      return db.transaction(() => {
        const inv = get(id);
        requireActive(inv);
        db.run("UPDATE invoices SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", [
          iso(), actorId, r, iso(), inv.id,
        ]);
        audit.write(actorId, "invoice.cancelled", `#${inv.number}`, {
          entityType: "invoice",
          entityId: inv.id,
          changes: [{ field: "Status", from: "Active", to: "Cancelled" }, { field: "Reason", from: "", to: r }],
        });
        return get(inv.id);
      });
    },

    list(search = "") {
      const s = v.text(search, "Search", { max: 100 });
      let where = "";
      let params = [];
      if (s) {
        const like = likePattern(s);
        where = `WHERE CAST(number AS TEXT) LIKE ? ESCAPE '\\' OR bill_name LIKE ? ESCAPE '\\' OR bill_company LIKE ? ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM invoice_items it WHERE it.invoice_id = invoices.id AND it.description LIKE ? ESCAPE '\\')`;
        params = [like, like, like, like];
      }
      return db
        .all(
          `SELECT id, number, invoice_date, bill_name, bill_company, total_cents, status, ${PAID_SQL} AS paid_cents
           FROM invoices ${where} ORDER BY number DESC LIMIT 1000`,
          params
        )
        .map((r) => ({
          id: r.id,
          number: r.number,
          date: r.invoice_date,
          customerName: r.bill_name,
          company: r.bill_company,
          totalCents: r.total_cents,
          paidCents: r.paid_cents,
          remainingCents: Math.max(r.total_cents - r.paid_cents, 0),
          status: r.status,
          paymentStatus: paymentStatus(r.total_cents, r.paid_cents),
        }));
    },

    /** Find an invoice id by its number (for the Activity Log filter). */
    idForNumber(number) {
      const row = db.get("SELECT id FROM invoices WHERE number = ?", [number]);
      return row ? row.id : null;
    },
  };
}

module.exports = { createInvoices, lineAmounts, cleanItems, paymentStatus, PAYMENT_METHODS };
