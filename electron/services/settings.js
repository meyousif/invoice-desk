"use strict";
// Company details and app options, stored as key/value rows.

const { invalid } = require("../errors");
const v = require("../validate");
const { PLACEHOLDER_LOGO } = require("./placeholderLogo");
const { CURRENCIES, DEFAULT_CURRENCY, currencySymbol, currencyList } = require("../currencies");

const DEFAULTS = {
  companyName: "Your Company Name LLC",
  companyAddress: "123 Main Street\nYour City, ST 00000",
  companyPhone: "(000) 000-0000",
  companyEmail: "billing@yourcompany.example",
  companyWebsite: "",
  logo: PLACEHOLDER_LOGO,
  accentColor: "#e8730c", // orange: PDF headings, lines and highlights
  darkColor: "#3a3a3a", // dark grey: PDF table header and company name
  currencyCode: DEFAULT_CURRENCY,
  nextInvoiceNumber: 1001,
  nextQuotationNumber: 1001,
  autoLockMinutes: 10,
  defaultNotes: "Thank you for your business!",
  footerText: "",
  companySignature: "", // optional; prints only on invoices where "Add saved company signature" is ticked
};

const MAX_LOGO_CHARS = 1_500_000; // about 1 MB picture
const LOGO_RE = /^data:image\/(png|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

function colour(x) {
  const s = String(x ?? "");
  if (!/^#[0-9a-f]{6}$/i.test(s)) throw invalid("Colour is not valid.");
  return s.toLowerCase();
}

const LABELS = {
  companyName: "Company name", companyAddress: "Address", companyPhone: "Phone", companyEmail: "Email", companyWebsite: "Website",
  logo: "Logo", accentColor: "Main colour", darkColor: "Dark colour", currencyCode: "Currency", nextInvoiceNumber: "Next invoice number",
  nextQuotationNumber: "Next quotation number", autoLockMinutes: "Auto-lock minutes",
  defaultNotes: "Default note", footerText: "Footer line", companySignature: "Company signature",
};
const PICTURES = new Set(["logo", "companySignature"]);
const shown = (key, value) => (PICTURES.has(key) ? (value ? "picture set" : "none") : String(value));

const RULES = {
  companyName: (x) => v.text(x, "Company name", { required: true, max: 120 }),
  companyAddress: (x) => v.text(x, "Address", { max: 400 }),
  companyPhone: (x) => v.text(x, "Phone", { max: 60 }),
  companyEmail: (x) => v.text(x, "Email", { max: 120 }),
  companyWebsite: (x) => v.text(x, "Website", { max: 120 }),
  logo(x) {
    const s = String(x ?? "");
    if (s === "") return "";
    if (s.length > MAX_LOGO_CHARS || !LOGO_RE.test(s)) throw invalid("The logo must be a PNG or JPG picture smaller than 1 MB.");
    return s;
  },
  accentColor: (x) => colour(x),
  darkColor: (x) => colour(x),
  currencyCode(x) {
    if (!Object.prototype.hasOwnProperty.call(CURRENCIES, x)) throw invalid("Currency is not valid.");
    return x;
  },
  nextInvoiceNumber: (x) => v.intInRange(x, "Next invoice number", 1, 999999999),
  nextQuotationNumber: (x) => v.intInRange(x, "Next quotation number", 1, 999999999),
  autoLockMinutes: (x) => v.intInRange(x, "Auto-lock minutes", 1, 240),
  defaultNotes: (x) => v.text(x, "Default note", { max: 1000 }),
  footerText: (x) => v.text(x, "Footer line", { max: 200 }),
  companySignature: (x) => v.signatureImage(x, "Company signature"),
};

function createSettings(db, audit) {
  function getAll() {
    const out = { ...DEFAULTS };
    for (const row of db.all("SELECT key, value FROM settings")) {
      if (row.key in DEFAULTS) out[row.key] = JSON.parse(row.value);
    }
    // worked out from the code, never stored: what is written in front of amounts
    out.currencySymbol = currencySymbol(out.currencyCode);
    out.currencies = currencyList();
    return out;
  }

  return {
    getAll,
    get: (key) => getAll()[key],
    defaults: () => ({ ...DEFAULTS }),

    /** Only known keys are accepted; each value is checked. */
    update(actorId, changes) {
      v.plainObject(changes, "Settings");
      const clean = {};
      for (const [key, value] of Object.entries(changes)) {
        if (!RULES[key]) throw invalid(`Unknown setting: ${key}`);
        clean[key] = RULES[key](value);
      }
      const before = getAll();
      const logged = Object.entries(clean)
        .filter(([key, value]) => before[key] !== value)
        .map(([key, value]) => ({ field: LABELS[key] || key, from: shown(key, before[key]), to: PICTURES.has(key) && value ? "new picture" : shown(key, value) }));
      if (!logged.length) return before;
      db.transaction(() => {
        for (const [key, value] of Object.entries(clean)) {
          db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
            key,
            JSON.stringify(value),
          ]);
        }
        audit.write(actorId, "settings.updated", logged.map((c) => c.field).join(", "), { entityType: "settings", changes: logged });
      });
      return getAll();
    },

    /** Used inside the invoice transaction when a number is taken. */
    setRaw(key, value) {
      db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [
        key,
        JSON.stringify(value),
      ]);
    },
  };
}

module.exports = { createSettings, DEFAULTS };
