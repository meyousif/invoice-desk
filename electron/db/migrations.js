"use strict";
// Each entry upgrades the database by one version. Never edit an old entry:
// add a new one at the end. The current version is stored in PRAGMA user_version.

const MIGRATIONS = [
  // 1: first version
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE customers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    company TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE invoices (
    id INTEGER PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    invoice_date TEXT NOT NULL,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    bill_name TEXT NOT NULL DEFAULT '',
    bill_company TEXT NOT NULL DEFAULT '',
    bill_phone TEXT NOT NULL DEFAULT '',
    bill_email TEXT NOT NULL DEFAULT '',
    bill_address TEXT NOT NULL DEFAULT '',
    ship_to TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    total_cents INTEGER NOT NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE invoice_items (
    id INTEGER PRIMARY KEY,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    description TEXT NOT NULL,
    qty REAL NOT NULL,
    price_cents INTEGER NOT NULL,
    total_cents INTEGER NOT NULL,
    discount_terms TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    user_id INTEGER,
    action TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL
  );

  CREATE INDEX idx_invoice_items_invoice ON invoice_items(invoice_id, position);
  CREATE INDEX idx_invoices_customer ON invoices(customer_id);
  CREATE INDEX idx_customers_name ON customers(name, company);
  `,

  // 2: real line discounts (% or fixed amount) and a separate Terms column; invoice subtotal and total discount
  `
  ALTER TABLE invoice_items RENAME COLUMN discount_terms TO terms;
  ALTER TABLE invoice_items ADD COLUMN gross_cents INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE invoice_items ADD COLUMN discount_type TEXT NOT NULL DEFAULT 'amount';
  ALTER TABLE invoice_items ADD COLUMN discount_percent REAL NOT NULL DEFAULT 0;
  ALTER TABLE invoice_items ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
  UPDATE invoice_items SET gross_cents = total_cents;

  ALTER TABLE invoices ADD COLUMN subtotal_cents INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE invoices ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
  UPDATE invoices SET subtotal_cents = total_cents;
  `,

  // 3: optional signatures. Empty means "print a blank line to sign by hand".
  `
  ALTER TABLE invoices ADD COLUMN company_signature_source TEXT NOT NULL DEFAULT 'none';
  ALTER TABLE invoices ADD COLUMN company_signature TEXT NOT NULL DEFAULT '';
  ALTER TABLE invoices ADD COLUMN customer_signature TEXT NOT NULL DEFAULT '';
  ALTER TABLE invoices ADD COLUMN customer_signer_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE invoices ADD COLUMN customer_signed_date TEXT NOT NULL DEFAULT '';
  `,

  // 4: payments, quotations, cancelling instead of deleting, account lock-out, and a detailed history log
  `
  ALTER TABLE users ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN locked_until TEXT NOT NULL DEFAULT '';

  ALTER TABLE invoices ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
  ALTER TABLE invoices ADD COLUMN cancelled_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE invoices ADD COLUMN cancelled_by INTEGER;
  ALTER TABLE invoices ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
  ALTER TABLE invoices ADD COLUMN from_quotation_id INTEGER;

  CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id),
    paid_on TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    method TEXT NOT NULL CHECK (method IN ('cash', 'bank', 'cheque')),
    note TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    cancelled_at TEXT NOT NULL DEFAULT '',
    cancelled_by INTEGER,
    cancel_reason TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_payments_invoice ON payments(invoice_id);

  CREATE TABLE quotations (
    id INTEGER PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    quote_date TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    bill_name TEXT NOT NULL DEFAULT '',
    bill_company TEXT NOT NULL DEFAULT '',
    bill_phone TEXT NOT NULL DEFAULT '',
    bill_email TEXT NOT NULL DEFAULT '',
    bill_address TEXT NOT NULL DEFAULT '',
    ship_to TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    subtotal_cents INTEGER NOT NULL DEFAULT 0,
    discount_cents INTEGER NOT NULL DEFAULT 0,
    total_cents INTEGER NOT NULL,
    company_signature_source TEXT NOT NULL DEFAULT 'none',
    company_signature TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    converted_invoice_id INTEGER,
    cancelled_at TEXT NOT NULL DEFAULT '',
    cancelled_by INTEGER,
    cancel_reason TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE quotation_items (
    id INTEGER PRIMARY KEY,
    quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    description TEXT NOT NULL,
    qty REAL NOT NULL,
    price_cents INTEGER NOT NULL,
    gross_cents INTEGER NOT NULL DEFAULT 0,
    discount_type TEXT NOT NULL DEFAULT 'amount',
    discount_percent REAL NOT NULL DEFAULT 0,
    discount_cents INTEGER NOT NULL DEFAULT 0,
    total_cents INTEGER NOT NULL,
    terms TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_quotation_items_quotation ON quotation_items(quotation_id, position);

  ALTER TABLE audit_log ADD COLUMN entity_type TEXT NOT NULL DEFAULT '';
  ALTER TABLE audit_log ADD COLUMN entity_id INTEGER;
  ALTER TABLE audit_log ADD COLUMN changes TEXT NOT NULL DEFAULT '';
  UPDATE audit_log SET entity_type = 'invoice',
    entity_id = (SELECT i.id FROM invoices i WHERE '#' || i.number = audit_log.details)
    WHERE action LIKE 'invoice.%' AND details LIKE '#%';
  CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
  CREATE INDEX idx_audit_at ON audit_log(at);

  -- the history log can only grow: no row can be changed or removed
  CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'The history log cannot be changed.'); END;
  CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'The history log cannot be deleted.'); END;

  -- the old default red becomes the new default orange (a colour picked by hand is kept)
  UPDATE settings SET value = '"#e8730c"' WHERE key = 'accentColor' AND value = '"#c62828"';
  `,
];

const CURRENT_VERSION = MIGRATIONS.length;

function migrate(db) {
  const { user_version: version } = db.get("PRAGMA user_version");
  if (version > CURRENT_VERSION) {
    throw new Error("This database was made by a newer version of Invoice Desk.");
  }
  for (let v = version; v < CURRENT_VERSION; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
}

module.exports = { migrate, CURRENT_VERSION, MIGRATIONS };
