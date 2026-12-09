"use strict";
// Automatic checks for the business rules. Run with: npm test

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Database } = require("../electron/db/database");
const { createServices } = require("../electron/services");
const { renderDocumentHtml, money } = require("../electron/pdf/invoiceTemplate");
const { MIGRATIONS } = require("../electron/db/migrations");

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "invoicedesk-test-"));
  const clock = { t: Date.parse("2026-12-08T10:00:00Z") };
  const db = await Database.open(path.join(dir, "test.sqlite"));
  const s = createServices(db, { dataDir: dir, now: () => clock.t });
  return { dir, clock, db, s };
}

const ADMIN = { username: "admin", displayName: "Test Admin", password: "correct horse 1" };
const ITEM = { description: "Vinyl banner", qty: "12.5", price: "4.20", terms: "Net 30" };
const BILL = { name: "Jane Tester", company: "Example Co E001", phone: "555-0100", email: "jane@example.test", address: "1 Fake St" };

test("first run asks for an admin; password is stored hashed", async () => {
  const { s, db } = await setup();
  assert.equal(s.auth.status().needsSetup, true);
  const st = await s.auth.setupAdmin(ADMIN);
  assert.equal(st.user.role, "admin");
  const row = db.get("SELECT password_hash FROM users");
  assert.notEqual(row.password_hash, ADMIN.password);
  assert.match(row.password_hash, /^\$2[aby]\$11\$/);
  await assert.rejects(s.auth.setupAdmin({ ...ADMIN, username: "second" }), { code: "FORBIDDEN" });
});

test("sign-in: wrong password refused, account locked after 5 wrong tries", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.auth.logout();
  await assert.rejects(s.auth.login({ username: "admin", password: "nope nope" }), { code: "SIGN_IN_FAILED" });
  for (let i = 0; i < 4; i++) await assert.rejects(s.auth.login({ username: "admin", password: "x" }));
  await assert.rejects(s.auth.login(ADMIN), { code: "ACCOUNT_LOCKED" });
  const ok = await (async () => {
    const { s: s2 } = await setup();
    await s2.auth.setupAdmin(ADMIN);
    s2.auth.logout();
    return s2.auth.login({ username: "ADMIN", password: ADMIN.password });
  })();
  assert.equal(ok.user.username, "admin");
});

test("auto-lock after the idle time, unlock with password", async () => {
  const { s, clock } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.auth.requirePermission("docs.read");
  clock.t += 11 * 60 * 1000; // default 10 minutes
  assert.throws(() => s.auth.requirePermission("docs.read"), { code: "LOCKED" });
  await assert.rejects(s.auth.unlock("wrong pass"), { code: "SIGN_IN_FAILED" });
  await s.auth.unlock(ADMIN.password);
  assert.ok(s.auth.requirePermission("docs.read"));
});

test("staff cannot change settings, manage users or restore", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  await s.auth.createUser(1, { username: "sam", displayName: "Sam", password: "staffpass1", role: "staff" });
  s.auth.logout();
  await s.auth.login({ username: "sam", password: "staffpass1" });
  assert.ok(s.auth.requirePermission("docs.create"));
  for (const p of ["settings.write", "users.manage", "backup.manage"]) {
    assert.throws(() => s.auth.requirePermission(p), { code: "FORBIDDEN" });
  }
});

test("cannot turn off the last administrator or yourself", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  assert.throws(() => s.auth.setUserActive(1, 1, false), { code: "INVALID" });
});

test("invoice numbers go up by one; totals are qty x price", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const a = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM, { description: "Install", qty: "3", price: "100" }] });
  assert.equal(a.number, 1001);
  assert.equal(a.items[0].totalCents, 5250); // 12.5 x 4.20 = 52.50
  assert.equal(a.totalCents, 35250);
  const b = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  assert.equal(b.number, 1002);
  assert.equal(s.invoices.nextNumber(), 1003);
});

test("a lower 'next number' in settings never creates a duplicate", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  s.settings.update(1, { nextInvoiceNumber: 5 });
  assert.equal(s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] }).number, 1002);
});

test("editing keeps the number; new customer is saved automatically", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const a = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  assert.equal(s.customers.list().length, 1);
  const edited = s.invoices.save(1, { id: a.id, date: "2026-12-09", customerId: a.customerId, bill: BILL, items: [{ ...ITEM, qty: "1" }] });
  assert.equal(edited.number, a.number);
  assert.equal(edited.totalCents, 420);
  assert.equal(s.customers.list().length, 1);
});

test("search finds invoices by number, customer and item", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  s.invoices.save(1, { date: "2026-12-08", bill: { name: "Bob Other" }, items: [{ description: "Sign", qty: 1, price: 1 }] });
  assert.equal(s.invoices.list("1001").length, 1);
  assert.equal(s.invoices.list("example co").length, 1);
  assert.equal(s.invoices.list("banner").length, 1);
  assert.equal(s.invoices.list("%").length, 0);
  assert.equal(s.customers.list("bob").length, 1);
});

test("bad input is refused with a clear message", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  assert.throws(() => s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [] }), /at least one item/);
  assert.throws(() => s.invoices.save(1, { date: "2026-12-08", bill: {}, items: [ITEM] }), /name or company/);
  assert.throws(() => s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [{ ...ITEM, price: "abc" }] }), /price per foot/);
  assert.throws(() => s.settings.update(1, { evil: 1 }), /Unknown setting/);
  assert.throws(() => s.settings.update(1, { logo: "javascript:alert(1)" }), /logo/);
});

test("deleting a customer keeps their past invoices intact", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const a = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  s.customers.remove(1, a.customerId);
  const again = s.invoices.get(a.id);
  assert.equal(again.customerId, null);
  assert.equal(again.bill.company, BILL.company);
});

test("backup and restore round trip, with a safety copy", async () => {
  const { s, dir } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  const bytes = s.backup.exportBytes(1);
  s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  assert.equal(s.invoices.list().length, 2);
  const summary = await s.backup.restore(1, bytes);
  assert.equal(summary.invoices, 1);
  assert.equal(s.invoices.list().length, 1);
  assert.equal(fs.readdirSync(path.join(dir, "safety-copies")).length, 1);
  await assert.rejects(s.backup.inspect(Buffer.from("not a database at all, just some text that is long enough to pass the size check......")), { code: "INVALID" });
});

test("data survives closing and reopening the database file", async () => {
  const { s, dir, db } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  db.close();
  const reopened = await Database.open(path.join(dir, "test.sqlite"));
  assert.equal(reopened.get("SELECT COUNT(*) AS n FROM invoices").n, 1);
});

test("PDF page escapes customer text", () => {
  const html = renderDocumentHtml(
    { kind: "invoice", number: 1001, date: "2026-12-08", paidCents: 0, remainingCents: 100, paymentStatus: "unpaid", bill: { name: "<script>x</script>" }, shipTo: "", notes: "",
      subtotalCents: 100, discountCents: 0, totalCents: 100,
      items: [{ description: "<b>a</b>", qty: 1, priceCents: 100, grossCents: 100, discountType: "amount", discountPercent: 0,
        discountCents: 0, totalCents: 100, terms: "" }] },
    { companyName: "Example Co", accentColor: "#c62828", currencySymbol: "Rs. ", logo: "" }
  );
  assert.ok(!html.includes("<script>x"));
  assert.ok(html.includes("&lt;b&gt;a&lt;/b&gt;"));
  assert.ok(html.includes("12/08/2026"));
  assert.ok(html.includes("Rs. 1"));
  assert.ok(!html.includes("$"));
});

// ---------- currency ----------

test("currency is Pakistani Rupees by default and shown as Rs. 12,500", async () => {
  const { s } = await setup();
  const all = s.settings.getAll();
  assert.equal(all.currencyCode, "PKR");
  assert.equal(all.currencySymbol, "Rs. ");
  assert.equal(money(1250000, all.currencySymbol), "Rs. 12,500");
  assert.equal(money(1250050, all.currencySymbol), "Rs. 12,500.50");
  await s.auth.setupAdmin(ADMIN);
  assert.equal(s.settings.update(1, { currencyCode: "USD" }).currencySymbol, "$");
  assert.throws(() => s.settings.update(1, { currencyCode: "XYZ" }), /Currency/);
});

test("the PDF shows rupees, the discount column, subtotal, total discount and grand total", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [
    { description: "Letters", qty: "10", price: "1500", discountType: "percent", discount: "10", terms: "Net 30" },
  ] });
  const html = renderDocumentHtml(inv, s.settings.getAll());
  for (const t of ["Rs. 15,000", "10%", "Rs. 1,500", "Rs. 13,500", "Subtotal", "Total Discount", "GRAND TOTAL", "Net 30", ">Discount<", ">Terms<"]) {
    assert.ok(html.includes(t), "PDF should include " + t);
  }
  assert.ok(!html.includes("$"));
});

// ---------- line discounts ----------

test("percent discount: line total = qty x price minus the percent", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [
    { description: "Letters", qty: "10", price: "1500", discountType: "percent", discount: "10" },
  ] });
  const it = inv.items[0];
  assert.equal(it.grossCents, 1500000);
  assert.equal(it.discountCents, 150000);
  assert.equal(it.totalCents, 1350000);
  assert.equal(it.discountPercent, 10);
});

test("fixed Rs. discount is taken off the line", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [
    { description: "Letters", qty: "2", price: "1000", discountType: "amount", discount: "250" },
  ] });
  assert.equal(inv.items[0].discountCents, 25000);
  assert.equal(inv.items[0].totalCents, 175000);
});

test("subtotal, total discount and grand total add up over all lines", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [
    { description: "A", qty: "10", price: "1500", discountType: "percent", discount: "10" },
    { description: "B", qty: "2", price: "1000", discountType: "amount", discount: "250" },
    { description: "C", qty: "1", price: "500" },
  ] });
  assert.equal(inv.subtotalCents, 1500000 + 200000 + 50000);
  assert.equal(inv.discountCents, 150000 + 25000);
  assert.equal(inv.totalCents, inv.subtotalCents - inv.discountCents);
  assert.equal(s.invoices.get(inv.id).totalCents, 1575000);
});

test("terms are kept as free text", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  assert.equal(inv.items[0].terms, "Net 30");
  assert.equal(inv.items[0].discountCents, 0);
});

test("a discount bigger than the line, or over 100%, is refused", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const save = (item) => s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [{ description: "X", qty: "1", price: "100", ...item }] });
  assert.throws(() => save({ discountType: "amount", discount: "150" }), /more than the line amount/);
  assert.throws(() => save({ discountType: "percent", discount: "101" }), /0 to 100/);
  assert.throws(() => save({ discountType: "weird", discount: "1" }), /discount type/);
});

test("invoices made before this change keep their numbers and terms", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "invoicedesk-old-"));
  const file = path.join(dir, "old.sqlite");
  const old = await Database.fromBuffer(null);
  old.exec(MIGRATIONS[0]);
  old.exec("PRAGMA user_version = 1");
  old.exec(`INSERT INTO invoices (id, number, invoice_date, bill_name, total_cents, created_at, updated_at)
            VALUES (1, 1001, '2026-12-01', 'Old Customer', 5000, 'x', 'x')`);
  old.exec(`INSERT INTO invoice_items (invoice_id, position, description, qty, price_cents, total_cents, discount_terms)
            VALUES (1, 0, 'Old item', 1, 5000, 5000, 'Net 15')`);
  fs.writeFileSync(file, old.exportBytes());
  const db = await Database.open(file);
  const s = createServices(db, { dataDir: dir });
  const inv = s.invoices.get(1);
  assert.equal(inv.items[0].terms, "Net 15");
  assert.equal(inv.items[0].grossCents, 5000);
  assert.equal(inv.subtotalCents, 5000);
  assert.equal(inv.discountCents, 0);
  assert.equal(inv.totalCents, 5000);
});

// ---------- signatures ----------

const SIG_A = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const SIG_B = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const signedInvoice = async (extra = {}) => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.settings.update(1, { logo: "" });
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM], ...extra });
  return { s, inv, html: renderDocumentHtml(inv, s.settings.getAll()) };
};
const signatureImages = (html) => (html.match(/class="sign-img"/g) || []).length;

test("every PDF has two signature boxes with blank lines by default", async () => {
  const { inv, html } = await signedInvoice();
  assert.equal(inv.companySignatureSource, "none");
  assert.equal(inv.companySignature, "");
  for (const t of ["Authorized Signature", "Customer Signature", "Name:", "Date:"]) assert.ok(html.includes(t), t);
  assert.equal(signatureImages(html), 0);
});

test("a saved company signature does NOT print unless the invoice asks for it", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.settings.update(1, { companySignature: SIG_A });
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM] });
  assert.equal(inv.companySignature, "");
  assert.equal(signatureImages(renderDocumentHtml(inv, s.settings.getAll())), 0);
});

test("'Add saved company signature' prints it, and later changes in Settings do not alter old invoices", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  s.settings.update(1, { companySignature: SIG_A });
  const inv = s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM], companySignatureSource: "saved" });
  assert.equal(inv.companySignature, SIG_A);
  const html = renderDocumentHtml(inv, s.settings.getAll());
  assert.equal(signatureImages(html), 1);
  assert.ok(html.includes(SIG_A));
  s.settings.update(1, { companySignature: SIG_B });
  const resaved = s.invoices.save(1, { ...inv, id: inv.id, items: inv.items.map((it) => ({ ...it, price: "4.20", qty: "12.5" })) });
  assert.equal(resaved.companySignature, SIG_A);
});

test("asking for the saved signature when none is saved gives a clear message", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  assert.throws(
    () => s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM], companySignatureSource: "saved" }),
    /No company signature is saved/
  );
});

test("company 'Sign now' signature is saved with the invoice and printed", async () => {
  const { inv, html } = await signedInvoice({ companySignatureSource: "drawn", companySignature: SIG_A });
  assert.equal(inv.companySignature, SIG_A);
  assert.equal(signatureImages(html), 1);
});

test("the customer box is always blank: signed by hand on the printed copy", async () => {
  // even if a customer signature, name or date is sent, nothing is kept or printed
  const { s, inv, html } = await signedInvoice({
    customerSignature: SIG_B, customerSignerName: "Jane Tester", customerSignedDate: "2026-12-09",
  });
  assert.equal(inv.customerSignature, undefined);
  assert.equal(signatureImages(html), 0);
  assert.ok(!html.includes("12/09/2026"));
  const box = html.slice(html.indexOf("Customer Signature"));
  assert.ok(!box.includes("Jane Tester"));
  assert.match(box, /Name:\s*<span class="fill"><\/span>/);
  assert.match(box, /Date:\s*<span class="fill"><\/span>/);
  // an invoice signed with the earlier version also prints a blank customer box
  s.db.run("UPDATE invoices SET customer_signature = ?, customer_signer_name = 'Old Name', customer_signed_date = '2026-12-01' WHERE id = ?", [SIG_B, inv.id]);
  const old = renderDocumentHtml(s.invoices.get(inv.id), s.settings.getAll());
  assert.equal(signatureImages(old), 0);
  assert.ok(!old.includes("Old Name"));
});

test("only real PNG/JPG signature pictures are accepted", async () => {
  const { s } = await setup();
  await s.auth.setupAdmin(ADMIN);
  const bad = ["javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGI+"];
  for (const b of bad) {
    assert.throws(() => s.settings.update(1, { companySignature: b }), /signature/i);
    assert.throws(() => s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM], companySignatureSource: "drawn", companySignature: b }), /signature/i);
  }
  assert.throws(() => s.invoices.save(1, { date: "2026-12-08", bill: BILL, items: [ITEM], companySignatureSource: "drawn" }), /signature/i);
});
