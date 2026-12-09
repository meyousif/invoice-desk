"use strict";
// Payments, quotations, roles, the history log, password rules and the new PDF design. Run with: npm test

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Database } = require("../electron/db/database");
const { createServices } = require("../electron/services");
const { renderDocumentHtml, footerHtml } = require("../electron/pdf/invoiceTemplate");
const { MIGRATIONS } = require("../electron/db/migrations");
const { can } = require("../electron/services/permissions");

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "invoicedesk-v4-"));
  const clock = { t: Date.parse("2026-12-09T10:00:00Z") };
  const file = path.join(dir, "test.sqlite");
  const db = await Database.open(file);
  const s = createServices(db, { dataDir: dir, now: () => clock.t });
  await s.auth.setupAdmin(ADMIN);
  return { dir, file, clock, db, s };
}

const ADMIN = { username: "admin", displayName: "Test Admin", password: "correct horse 1" };
const BILL = { name: "Jane Tester", company: "Example Co E001", phone: "555-0100" };
const ITEMS = [{ description: "Steel letters", qty: "10", price: "1000", terms: "Net 30" }]; // Rs. 10,000
const newInvoice = (s, extra = {}) => s.invoices.save(1, { date: "2026-12-09", bill: BILL, items: ITEMS, ...extra });
const newQuote = (s, extra = {}) => s.quotations.save(1, { date: "2026-12-09", bill: BILL, items: ITEMS, ...extra });
const pdf = (s, doc) => renderDocumentHtml(doc, s.settings.getAll());

// ---------- payments ----------

test("Paid / Advance is recorded with the invoice; Remaining = Grand Total - Paid", async () => {
  const { s } = await setup();
  const inv = newInvoice(s, { advance: { amount: "2500", method: "cash" } });
  assert.equal(inv.totalCents, 1000000);
  assert.equal(inv.paidCents, 250000);
  assert.equal(inv.remainingCents, 750000);
  assert.equal(inv.paymentStatus, "partial");
  assert.equal(inv.payments.length, 1);
  assert.equal(inv.payments[0].method, "cash");
  assert.equal(inv.payments[0].date, "2026-12-09");
});

test("more payments can be recorded later and Remaining is worked out again", async () => {
  const { s } = await setup();
  let inv = newInvoice(s);
  assert.equal(inv.paymentStatus, "unpaid");
  inv = s.invoices.addPayment(1, inv.id, { date: "2026-12-10", amount: "4000", method: "bank", note: "First part" });
  assert.equal(inv.remainingCents, 600000);
  assert.equal(inv.paymentStatus, "partial");
  inv = s.invoices.addPayment(1, inv.id, { date: "2026-12-11", amount: "6000", method: "cheque", note: "Cheque 123" });
  assert.equal(inv.remainingCents, 0);
  assert.equal(inv.paymentStatus, "paid");
  assert.deepEqual(inv.payments.map((p) => p.method), ["bank", "cheque"]);
  assert.throws(() => s.invoices.addPayment(1, inv.id, { date: "2026-12-12", amount: "1", method: "cash" }), /already fully paid/);
});

test("a payment more than the remaining amount, or with a wrong method, is refused", async () => {
  const { s } = await setup();
  const inv = newInvoice(s, { advance: { amount: "9000", method: "cash" } });
  assert.throws(() => s.invoices.addPayment(1, inv.id, { date: "2026-12-10", amount: "1500", method: "cash" }), /more than the remaining Rs\. 1,000/);
  assert.throws(() => s.invoices.addPayment(1, inv.id, { date: "2026-12-10", amount: "10", method: "card" }), /cash, bank or cheque/);
  assert.throws(() => s.invoices.addPayment(1, inv.id, { date: "2026-12-10", amount: "0", method: "cash" }), /amount/);
  assert.throws(() => newInvoice(s, { advance: { amount: "20000", method: "cash" } }), /more than the grand total/);
});

test("Past Invoices shows Unpaid / Partially Paid / Paid", async () => {
  const { s } = await setup();
  newInvoice(s);
  newInvoice(s, { advance: { amount: "100", method: "cash" } });
  newInvoice(s, { advance: { amount: "10000", method: "bank" } });
  const byNumber = Object.fromEntries(s.invoices.list().map((r) => [r.number, r]));
  assert.equal(byNumber[1001].paymentStatus, "unpaid");
  assert.equal(byNumber[1002].paymentStatus, "partial");
  assert.equal(byNumber[1002].remainingCents, 990000);
  assert.equal(byNumber[1003].paymentStatus, "paid");
});

test("a payment entered by mistake is cancelled (kept, not deleted) and Remaining goes back up", async () => {
  const { s, db } = await setup();
  const inv = newInvoice(s, { advance: { amount: "3000", method: "cash" } });
  assert.throws(() => s.invoices.cancelPayment(1, inv.payments[0].id, ""), /why/);
  const after = s.invoices.cancelPayment(1, inv.payments[0].id, "Typed the wrong amount");
  assert.equal(after.paidCents, 0);
  assert.equal(after.paymentStatus, "unpaid");
  assert.equal(after.payments[0].cancelled, true);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM payments").n, 1);
});

test("the grand total cannot be edited below what was already paid", async () => {
  const { s } = await setup();
  const inv = newInvoice(s, { advance: { amount: "5000", method: "cash" } });
  assert.throws(
    () => s.invoices.save(1, { id: inv.id, date: inv.date, bill: BILL, items: [{ description: "Smaller", qty: "1", price: "100" }] }),
    /cannot be less than the amount already paid \(Rs\. 5,000\)/
  );
});

// ---------- PDF design ----------

test("invoice PDF: A4, Paid and bold Remaining under the grand total, and no payment status badge", async () => {
  const { s } = await setup();
  const partial = newInvoice(s, { advance: { amount: "2500", method: "cash" } });
  const html = pdf(s, partial);
  assert.match(html, /size: A4/);
  assert.match(html, /Paid \/ Advance<\/span><span>Rs\. 2,500/);
  assert.match(html, /class="sum remaining"><span>Remaining<\/span><span>Rs\. 7,500/);
  assert.match(html, /\.sum\.remaining \{ font-weight: 800/);
  assert.ok(html.indexOf("GRAND TOTAL") < html.indexOf("Paid / Advance"));
  // the status stays inside the app only: no badge on any invoice PDF, whatever was paid
  const unpaid = newInvoice(s);
  const paid = newInvoice(s, { advance: { amount: "10000", method: "cash" } });
  assert.equal(paid.paymentStatus, "paid");
  for (const doc of [partial, unpaid, paid, s.invoices.cancel(1, unpaid.id, "Test of a cancelled one")]) {
    const h = pdf(s, doc);
    assert.ok(!h.includes('class="badge'), `no badge on invoice ${doc.number}`);
    for (const word of [">PAID<", ">PARTIAL<", ">UNPAID<"]) assert.ok(!h.includes(word), `${word} must not be on the PDF`);
    assert.match(h, /Paid \/ Advance/);
    assert.match(h, /Remaining/);
  }
  // orange and dark grey by default, zebra rows
  assert.match(html, /#e8730c/);
  assert.match(html, /#3a3a3a/);
  assert.match(html, /nth-child\(even\)/);
});

test("PDF footer has the page number; the old red default became orange, a chosen colour is kept", async () => {
  const { s } = await setup();
  const f = footerHtml(s.settings.getAll());
  assert.match(f, /class="pageNumber"/);
  assert.match(f, /class="totalPages"/);
  assert.equal(s.settings.get("accentColor"), "#e8730c");
});

test("a cancelled invoice stays in the record, cannot be edited, and prints CANCELLED", async () => {
  const { s } = await setup();
  const inv = newInvoice(s);
  assert.throws(() => s.invoices.cancel(1, inv.id, ""), /why/);
  const c = s.invoices.cancel(1, inv.id, "Customer changed the order");
  assert.equal(c.status, "cancelled");
  assert.equal(s.invoices.list().length, 1);
  assert.equal(s.invoices.list()[0].status, "cancelled");
  assert.throws(() => s.invoices.save(1, { id: inv.id, date: inv.date, bill: BILL, items: ITEMS }), /cancelled/);
  assert.throws(() => s.invoices.addPayment(1, inv.id, { date: "2026-12-10", amount: "1", method: "cash" }), /cancelled/);
  assert.match(pdf(s, c), /CANCELLED/);
  assert.match(pdf(s, c), /Customer changed the order/);
});

// ---------- quotations ----------

test("quotations have their own numbers (Q-1001), no Valid until date, and do not use invoice numbers", async () => {
  const { s } = await setup();
  const q = newQuote(s);
  assert.equal(q.label, "Q-1001");
  assert.ok(!("validUntil" in q), "a quotation has no Valid until date");
  assert.equal(q.status, "open");
  assert.equal(newQuote(s).label, "Q-1002");
  assert.equal(s.invoices.nextNumber(), 1001);
  assert.equal(newQuote(s, { validUntil: "2026-12-01" }).status, "open", "an old Valid until value sent by mistake is ignored");
  assert.ok(!("quoteValidDays" in s.settings.getAll()), "the 'valid for (days)' setting is gone");
  assert.throws(() => s.settings.update(1, { quoteValidDays: 30 }), /Unknown setting/);
  assert.equal(s.quotations.list("Q-1002").length, 1);
});

test("quotation PDF: titled QUOTATION, no Paid/Remaining and no customer signature", async () => {
  const { s } = await setup();
  const html = pdf(s, newQuote(s));
  assert.match(html, /QUOTATION/);
  assert.ok(!html.includes(">INVOICE<"));
  assert.ok(!html.includes("Valid until"), "no Valid until on the quotation PDF");
  assert.ok(!html.includes("Paid / Advance"));
  assert.ok(!html.includes("Remaining"));
  assert.ok(!html.includes("Customer Signature"));
  assert.match(html, /Authorized Signature/);
});

test("Convert to Invoice copies all details once; the quotation is then locked", async () => {
  const { s } = await setup();
  const q = newQuote(s, {
    shipTo: "Site 4", notes: "Price includes fitting",
    items: [{ description: "Panel", qty: "4", price: "2500", discountType: "percent", discount: "10", terms: "50% advance" }],
  });
  const inv = s.quotations.convertToInvoice(1, q.id);
  assert.equal(inv.number, 1001);
  assert.deepEqual(inv.bill, q.bill);
  assert.equal(inv.shipTo, "Site 4");
  assert.equal(inv.notes, "Price includes fitting");
  assert.deepEqual(inv.items, q.items);
  assert.equal(inv.totalCents, 900000);
  assert.equal(inv.fromQuotation.number, q.number);
  assert.equal(inv.paymentStatus, "unpaid");
  const after = s.quotations.get(q.id);
  assert.equal(after.status, "converted");
  assert.equal(after.convertedInvoice.number, 1001);
  assert.throws(() => s.quotations.convertToInvoice(1, q.id), /already turned into invoice #1001/);
  assert.throws(() => s.quotations.save(1, { id: q.id, date: q.date, bill: BILL, items: ITEMS }), /already/);
});

test("a quotation never expires by date; a cancelled one cannot be converted", async () => {
  const { s, clock } = await setup();
  const q = newQuote(s);
  clock.t = Date.parse("2027-12-20T10:00:00Z"); // a year later
  assert.equal(s.quotations.get(q.id).status, "open");
  assert.equal(s.quotations.list("")[0].status, "open");
  s.quotations.cancel(1, q.id, "Customer said no");
  assert.equal(s.quotations.get(q.id).status, "cancelled");
  assert.throws(() => s.quotations.convertToInvoice(1, q.id), /cancelled/);
});

// ---------- roles ----------

test("Staff can create and view, but not edit or cancel saved records, change settings, manage users or see the Activity Log", () => {
  for (const p of ["docs.read", "docs.create", "customers.read", "customers.create", "settings.read"]) assert.ok(can("staff", p), p);
  for (const p of ["docs.edit", "customers.edit", "settings.write", "users.manage", "backup.manage", "audit.read"]) {
    assert.ok(!can("staff", p), p);
    assert.ok(can("admin", p), p);
  }
});

test("Staff cannot change a saved customer's details through an invoice", async () => {
  const { s } = await setup();
  const first = newInvoice(s);
  assert.throws(
    () => s.invoices.save(2, { date: "2026-12-09", customerId: first.customerId, bill: { ...BILL, phone: "999" }, items: ITEMS, updateCustomer: true }),
    /Only an Admin/
  );
});

// ---------- passwords and lock-out ----------

test("only an Admin changes passwords, and must type their own current password", async () => {
  const { s, db } = await setup();
  await s.auth.createUser(1, { username: "sam", displayName: "Sam Staff", password: "staffpass1", role: "staff" });
  await assert.rejects(s.auth.changePassword(1, { userId: 2, adminPassword: "wrong one", newPassword: "newstaff12" }), /Admin password is not correct/);
  await s.auth.changePassword(1, { userId: 2, adminPassword: ADMIN.password, newPassword: "newstaff12" });
  await s.auth.changePassword(1, { userId: 1, adminPassword: ADMIN.password, newPassword: "new admin pass" });
  s.auth.logout();
  assert.equal((await s.auth.login({ username: "sam", password: "newstaff12" })).user.role, "staff");
  assert.throws(() => s.auth.requirePermission("users.manage"), { code: "FORBIDDEN" });
  const actions = db.all("SELECT action FROM audit_log WHERE action LIKE 'password.%'").map((r) => r.action);
  assert.deepEqual(actions, ["password.change_refused", "password.changed", "password.changed"]);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM audit_log WHERE changes LIKE '%newstaff%' OR details LIKE '%newstaff%'").n, 0);
});

test("5 wrong passwords lock the account for 5 minutes, even after restarting the app", async () => {
  const { s, file, clock, dir } = await setup();
  s.auth.logout();
  for (let i = 0; i < 4; i++) await assert.rejects(s.auth.login({ username: "admin", password: "bad" }), { code: "SIGN_IN_FAILED" });
  await assert.rejects(s.auth.login({ username: "admin", password: "bad" }), { code: "ACCOUNT_LOCKED" });
  s.db.close();
  const s2 = createServices(await Database.open(file), { dataDir: dir, now: () => clock.t });
  await assert.rejects(s2.auth.login(ADMIN), /locked for 5 more minute/);
  clock.t += 5 * 60 * 1000 + 1000;
  assert.equal((await s2.auth.login(ADMIN)).user.username, "admin");
  assert.ok(s2.audit.search({}).some((e) => e.action === "account.locked"));
});

// ---------- history log ----------

test("every change is logged: who, when, what, and old vs new values", async () => {
  const { s, clock } = await setup();
  const inv = newInvoice(s);
  clock.t += 60000;
  s.invoices.save(1, { id: inv.id, date: "2026-12-10", customerId: inv.customerId, bill: BILL, items: [{ ...ITEMS[0], qty: "12" }] });
  s.invoices.addPayment(1, inv.id, { date: "2026-12-11", amount: "500", method: "bank" });
  const h = s.audit.forRecord("invoice", inv.id);
  assert.deepEqual(h.map((e) => e.action), ["invoice.created", "invoice.edited", "payment.added"]);
  assert.equal(h[1].userName, "Test Admin");
  assert.equal(h[1].at, "2026-12-09T10:01:00.000Z");
  const edit = Object.fromEntries(h[1].changes.map((c) => [c.field, c]));
  assert.deepEqual([edit.Date.from, edit.Date.to], ["2026-12-09", "2026-12-10"]);
  assert.deepEqual([edit["Grand total"].from, edit["Grand total"].to], ["Rs. 10,000", "Rs. 12,000"]);
  assert.match(edit.Items.to, /12 ft/);
  assert.ok(!edit["Customer name"], "unchanged fields are not listed");
  assert.match(h[2].changes.find((c) => c.field === "Remaining").to, /Rs\. 11,500/);
});

test("the history log cannot be edited or deleted", async () => {
  const { db } = await setup();
  assert.throws(() => db.run("UPDATE audit_log SET action = 'x'"), /cannot be changed/);
  assert.throws(() => db.run("DELETE FROM audit_log"), /cannot be deleted/);
});

test("Activity Log filters by user, date and invoice or quotation number", async () => {
  const { s, clock } = await setup();
  await s.auth.createUser(1, { username: "sam", displayName: "Sam Staff", password: "staffpass1", role: "staff" });
  newInvoice(s);
  clock.t += 24 * 3600 * 1000;
  s.invoices.save(2, { date: "2026-12-10", bill: BILL, items: ITEMS });
  const q = newQuote(s);
  s.quotations.convertToInvoice(2, q.id);
  assert.ok(s.activity({ userId: 2 }).every((e) => e.userId === 2));
  assert.ok(s.activity({ userId: 2 }).length >= 3);
  assert.ok(s.activity({ from: "2026-12-10", to: "2026-12-10" }).every((e) => e.at >= "2026-12-10"));
  assert.ok(s.activity({ to: "2026-12-09" }).some((e) => e.action === "invoice.created"));
  assert.deepEqual(s.activity({ number: "1002" }).map((e) => e.action), ["invoice.created"]);
  assert.deepEqual(s.activity({ number: "Q-1001" }).map((e) => e.action).sort(), ["quotation.converted", "quotation.created"]);
  assert.equal(s.activity({ number: "9999" }).length, 0);
});

test("customer and settings changes are logged with old and new values", async () => {
  const { s } = await setup();
  const c = s.customers.create(1, { name: "Old Name" });
  s.customers.update(1, c.id, { name: "New Name" });
  s.settings.update(1, { companyName: "Example Signs E002" });
  const log = s.audit.search({});
  const cust = log.find((e) => e.action === "customer.edited");
  assert.deepEqual(cust.changes, [{ field: "Name", from: "Old Name", to: "New Name" }]);
  const set = log.find((e) => e.action === "settings.updated");
  assert.equal(set.changes[0].to, "Example Signs E002");
});

// ---------- upgrade ----------

test("upgrading an existing database keeps invoices and customers; they start as Unpaid", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "invoicedesk-up-"));
  const file = path.join(dir, "v3.sqlite");
  const old = await Database.fromBuffer(null);
  for (let i = 0; i < 3; i++) old.exec(MIGRATIONS[i]);
  old.exec("PRAGMA user_version = 3");
  old.exec(`INSERT INTO settings (key, value) VALUES ('accentColor', '"#c62828"')`);
  old.exec(`INSERT INTO customers (id, name, created_at, updated_at) VALUES (1, 'Kept Customer', 'x', 'x')`);
  old.exec(`INSERT INTO invoices (id, number, invoice_date, customer_id, bill_name, total_cents, subtotal_cents, created_at, updated_at)
            VALUES (1, 1001, '2026-12-01', 1, 'Kept Customer', 5000, 5000, 'x', 'x')`);
  old.exec(`INSERT INTO invoice_items (invoice_id, position, description, qty, price_cents, gross_cents, total_cents, terms)
            VALUES (1, 0, 'Old item', 1, 5000, 5000, 5000, 'Net 15')`);
  old.exec(`INSERT INTO audit_log (user_id, action, details, at) VALUES (NULL, 'invoice.created', '#1001', 'x')`);
  fs.writeFileSync(file, old.exportBytes());
  const s = createServices(await Database.open(file), { dataDir: dir });
  const inv = s.invoices.get(1);
  assert.equal(inv.number, 1001);
  assert.equal(inv.items[0].terms, "Net 15");
  assert.equal(inv.status, "active");
  assert.equal(inv.paymentStatus, "unpaid");
  assert.equal(inv.remainingCents, 5000);
  assert.equal(s.customers.list()[0].name, "Kept Customer");
  assert.equal(s.audit.forRecord("invoice", 1).length, 1, "the old 'created' entry is linked to its invoice");
  assert.equal(s.settings.get("accentColor"), "#e8730c");
});

// ---------- bulk PDF download ----------

const { saveManyPdfs, uniqueName, MAX_BULK } = require("../electron/pdf/bulk");
const { pdfFileName } = require("../electron/pdf/pdf");
const loadFilters = () => import("../src/lib/listFilters.mjs");

test("bulk PDF: every chosen invoice is saved into the folder, one file each, nothing overwritten", async () => {
  const { s, dir } = await setup();
  const a = newInvoice(s);
  const b = newInvoice(s, { advance: { amount: "2500", method: "cash" } });
  const out = path.join(dir, "out");
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, pdfFileName(a)), "older file"); // a file with the same name is already there
  const rendered = [];
  const result = await saveManyPdfs([a, b], out, async (doc) => {
    rendered.push(doc.number);
    return Buffer.from(`%PDF ${doc.number}`);
  });
  assert.deepEqual(rendered, [a.number, b.number]);
  assert.equal(result.count, 2);
  assert.equal(fs.readFileSync(path.join(out, pdfFileName(a)), "utf8"), "older file", "the old file is kept");
  const files = fs.readdirSync(out).sort();
  assert.equal(files.length, 3);
  assert.ok(files.includes(`Invoice ${a.number} - Example Co E001 (2).pdf`));
  assert.equal(fs.readFileSync(path.join(out, pdfFileName(b)), "utf8"), `%PDF ${b.number}`);
});

test("bulk PDF: works for quotations too, and refuses an empty or too long list", async () => {
  const { s, dir } = await setup();
  const q = newQuote(s);
  const result = await saveManyPdfs([q], dir, async () => Buffer.from("%PDF"));
  assert.equal(result.count, 1);
  assert.ok(fs.existsSync(path.join(dir, `Quotation ${q.label} - Example Co E001.pdf`)));
  await assert.rejects(saveManyPdfs([], dir, async () => Buffer.from("")), { code: "INVALID" });
  await assert.rejects(saveManyPdfs(new Array(MAX_BULK + 1).fill(q), dir, async () => Buffer.from("")), { code: "INVALID" });
  const taken = new Set(["a.pdf", "a (2).pdf"]);
  assert.equal(uniqueName("a.pdf", (n) => taken.has(n)), "a (3).pdf");
});

test("list filters: by status and by date range, used by Select all", async () => {
  const { filterDocuments } = await loadFilters();
  const { s } = await setup();
  newInvoice(s, { date: "2026-11-01" }); // unpaid
  newInvoice(s, { date: "2026-12-01", advance: { amount: "2500", method: "cash" } }); // partial
  newInvoice(s, { date: "2026-12-05", advance: { amount: "10000", method: "cash" } }); // paid
  const c = newInvoice(s, { date: "2026-12-06" });
  s.invoices.cancel(1, c.id, "Test of a cancelled one");
  const list = s.invoices.list("");
  const nums = (f) => filterDocuments(list, "invoice", f).map((d) => d.number).sort();
  assert.equal(filterDocuments(list, "invoice", {}).length, 4);
  assert.deepEqual(nums({ status: "unpaid" }), [list.find((d) => d.date === "2026-11-01").number]);
  assert.equal(nums({ status: "partial" }).length, 1);
  assert.equal(nums({ status: "paid" }).length, 1);
  assert.deepEqual(nums({ status: "cancelled" }), [c.number]);
  assert.equal(nums({ status: "unpaid", from: "2026-12-01" }).length, 0, "a cancelled invoice is not counted as unpaid");
  assert.equal(nums({ from: "2026-12-01", to: "2026-12-05" }).length, 2);
  newQuote(s);
  assert.equal(filterDocuments(s.quotations.list(""), "quotation", { status: "open" }).length, 1);
  assert.equal(filterDocuments(s.quotations.list(""), "quotation", { status: "expired" }).length, 0);
});
