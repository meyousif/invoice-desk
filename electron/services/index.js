"use strict";
// Builds all services around one database. Nothing here depends on Electron,
// so the same code is used by the app and by the automatic tests.

const { createAudit } = require("./audit");
const { createAuth } = require("./auth");
const { createSettings } = require("./settings");
const { createCustomers } = require("./customers");
const { createInvoices } = require("./invoices");
const { createQuotations, parseQuoteNumber } = require("./quotations");
const { createBackup } = require("./backup");
const v = require("../validate");

function createServices(db, { dataDir, now = () => Date.now() } = {}) {
  const audit = createAudit(db, now);
  const settings = createSettings(db, audit);
  const auth = createAuth(db, audit, { now, getAutoLockMinutes: () => settings.get("autoLockMinutes") });
  const customers = createCustomers(db, audit, now);
  const invoices = createInvoices(db, audit, settings, customers, now);
  const quotations = createQuotations(db, audit, settings, customers, invoices, now);
  const backup = createBackup(db, audit, dataDir, now);

  /** Activity Log search. "number" may be an invoice number (1001) or a quotation number (Q-1001). */
  function activity(filters = {}) {
    v.plainObject(filters, "Filters");
    const f = { userId: filters.userId || null, from: filters.from || "", to: filters.to || "" };
    const number = v.text(filters.number, "Number", { max: 20 });
    if (number) {
      const q = parseQuoteNumber(number);
      if (q !== null && /^\s*q/i.test(number)) {
        Object.assign(f, { entityType: "quotation", entityId: quotations.idForNumber(q) });
      } else {
        const n = Number(number.replace(/^#/, ""));
        Object.assign(f, { entityType: "invoice", entityId: Number.isInteger(n) ? invoices.idForNumber(n) : null });
      }
    }
    return audit.search(f);
  }

  return { db, audit, settings, auth, customers, invoices, quotations, backup, activity };
}

module.exports = { createServices };
