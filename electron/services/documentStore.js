"use strict";
// Database work shared by invoices and quotations. Table names come from this code only, never from the window.

const { invalid } = require("../errors");
const { toItem } = require("./documentRules");

const KINDS = {
  invoice: { table: "invoices", itemsTable: "invoice_items", fk: "invoice_id" },
  quotation: { table: "quotations", itemsTable: "quotation_items", fk: "quotation_id" },
};

function createDocumentStore(db, settings, customers, kind) {
  const { table, itemsTable, fk } = KINDS[kind];

  return {
    readItems(id) {
      return db.all(`SELECT * FROM ${itemsTable} WHERE ${fk} = ? ORDER BY position`, [id]).map(toItem);
    },

    writeItems(id, items) {
      db.run(`DELETE FROM ${itemsTable} WHERE ${fk} = ?`, [id]);
      items.forEach((it, i) => {
        db.run(
          `INSERT INTO ${itemsTable} (${fk}, position, description, qty, price_cents, gross_cents, discount_type,
            discount_percent, discount_cents, total_cents, terms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, i, it.description, it.qty, it.priceCents, it.grossCents, it.discountType, it.discountPercent,
            it.discountCents, it.totalCents, it.terms]
        );
      });
    },

    /** A new customer typed on the document is saved; an existing one changes only if asked (and allowed). */
    linkCustomer(actorId, doc, { canEditCustomers }) {
      if (doc.customerId) {
        const exists = db.get("SELECT id FROM customers WHERE id = ?", [doc.customerId]);
        if (!exists) return null;
        if (doc.updateCustomer) {
          if (!canEditCustomers) throw invalid("Only an Admin can change a saved customer's details. Untick “Also update this customer”.");
          customers.updateRow(actorId, doc.customerId, doc.bill);
        }
        return doc.customerId;
      }
      return customers.insert(actorId, doc.bill);
    },

    /** The picture to store for the company box. A "saved" signature is copied, so later changes in Settings do not alter this document. */
    companySignatureFor(doc, existing) {
      const { companySignatureSource: source, companySignature: drawn } = doc.sign;
      if (source === "drawn") return drawn;
      if (source !== "saved") return "";
      if (existing && existing.companySignatureSource === "saved" && existing.companySignature) return existing.companySignature;
      const saved = settings.get("companySignature");
      if (!saved) throw invalid("No company signature is saved yet. Add one in Settings, or untick “Add saved company signature”.");
      return saved;
    },

    writeSignature(id, doc, existing) {
      const extra = kind === "invoice" ? ", customer_signature = '', customer_signer_name = '', customer_signed_date = ''" : "";
      db.run(`UPDATE ${table} SET company_signature_source = ?, company_signature = ?${extra} WHERE id = ?`, [
        doc.sign.companySignatureSource,
        this.companySignatureFor(doc, existing),
        id,
      ]);
    },
  };
}

module.exports = { createDocumentStore };
