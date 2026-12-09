"use strict";
// Saved customers.

const { AppError } = require("../errors");
const v = require("../validate");
const { diff } = require("./audit");

const FIELD_NAMES = { name: "Name", company: "Company", phone: "Phone", email: "Email", address: "Address" };
const describe = (c) => Object.fromEntries(Object.entries(FIELD_NAMES).map(([k, label]) => [label, c[k] || ""]));

function cleanCustomer(data) {
  v.plainObject(data, "Customer");
  const c = {
    name: v.text(data.name, "Name", { max: 120 }),
    company: v.text(data.company, "Company", { max: 120 }),
    phone: v.text(data.phone, "Phone", { max: 60 }),
    email: v.text(data.email, "Email", { max: 120 }),
    address: v.text(data.address, "Address", { max: 400 }),
  };
  if (!c.name && !c.company) throw new AppError("INVALID", "Please enter the customer's name or company.");
  return c;
}

const likePattern = (search) => "%" + String(search).replace(/[\\%_]/g, (m) => "\\" + m) + "%";

const toCustomer = (r) => ({
  id: r.id,
  name: r.name,
  company: r.company,
  phone: r.phone,
  email: r.email,
  address: r.address,
  invoiceCount: r.invoice_count ?? undefined,
});

function createCustomers(db, audit, now = () => Date.now()) {
  const iso = () => new Date(now()).toISOString();

  function get(id) {
    const row = db.get("SELECT * FROM customers WHERE id = ?", [v.id(id, "Customer")]);
    if (!row) throw new AppError("NOT_FOUND", "This customer no longer exists.");
    return toCustomer(row);
  }

  /** Insert without its own transaction, so invoice saving can use it inside one. */
  function insert(actorId, data) {
    const c = cleanCustomer(data);
    const t = iso();
    const { id } = db.run(
      "INSERT INTO customers (name, company, phone, email, address, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [c.name, c.company, c.phone, c.email, c.address, t, t]
    );
    audit.write(actorId, "customer.created", c.company || c.name, {
      entityType: "customer",
      entityId: id,
      changes: diff({}, describe(c)),
    });
    return id;
  }

  function updateRow(actorId, id, data) {
    const c = cleanCustomer(data);
    const before = get(id);
    db.run("UPDATE customers SET name = ?, company = ?, phone = ?, email = ?, address = ?, updated_at = ? WHERE id = ?", [
      c.name, c.company, c.phone, c.email, c.address, iso(), id,
    ]);
    const changes = diff(describe(before), describe(c));
    if (changes.length) audit.write(actorId, "customer.edited", c.company || c.name, { entityType: "customer", entityId: id, changes });
  }

  return {
    get,
    insert,
    updateRow,

    list(search = "") {
      const s = v.text(search, "Search", { max: 100 });
      const where = s
        ? "WHERE c.name LIKE ? ESCAPE '\\' OR c.company LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\'"
        : "";
      const params = s ? Array(4).fill(likePattern(s)) : [];
      return db
        .all(
          `SELECT c.*, (SELECT COUNT(*) FROM invoices i WHERE i.customer_id = c.id) AS invoice_count
           FROM customers c ${where}
           ORDER BY CASE WHEN c.name = '' THEN c.company ELSE c.name END COLLATE NOCASE
           LIMIT 500`,
          params
        )
        .map(toCustomer);
    },

    create(actorId, data) {
      return db.transaction(() => get(insert(actorId, data)));
    },

    update(actorId, id, data) {
      return db.transaction(() => {
        updateRow(actorId, v.id(id, "Customer"), data);
        return get(id);
      });
    },

    /** Past invoices keep their own copy of the customer's details, so they are not affected. */
    remove(actorId, id) {
      const c = get(id);
      db.transaction(() => {
        db.run("DELETE FROM customers WHERE id = ?", [c.id]);
        audit.write(actorId, "customer.deleted", c.company || c.name, {
          entityType: "customer",
          entityId: c.id,
          changes: Object.entries(describe(c)).filter(([, x]) => x).map(([field, from]) => ({ field, from, to: "" })),
        });
      });
      return true;
    },
  };
}

module.exports = { createCustomers, likePattern };
