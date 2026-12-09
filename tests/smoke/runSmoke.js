"use strict";
// Developer check only (never part of the installed app): drives the real window,
// takes screenshots and writes a sample PDF into INVOICEDESK_SMOKE_DIR, then quits.

const fs = require("fs");
const path = require("path");
const { app } = require("electron");
const { documentToPdf } = require("../../electron/pdf/pdf");
const { renderDocumentHtml } = require("../../electron/pdf/invoiceTemplate");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const HELPERS = `
  window.__field = (label) => {
    const l = [...document.querySelectorAll('label.field')].find(x => x.querySelector('.field-label')?.textContent.trim() === label);
    return l && l.querySelector('input, textarea, select');
  };
  window.__set = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  window.__select = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  window.__click = (text) => {
    const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().includes(text));
    if (!b) throw new Error('no button ' + text);
    b.click();
  };
  window.__text = () => document.body.innerText;
  window.__actionBtn = (text) => {
    const b = [...document.querySelectorAll('.action-bar button')].find(x => x.textContent.trim() === text);
    if (!b) throw new Error('no action button ' + text);
    b.click();
  };
  window.__draw = () => {
    const c = document.querySelector('canvas.pad');
    const r = c.getBoundingClientRect();
    const ev = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: r.left + x, clientY: r.top + y, buttons: 1 }));
    ev('pointerdown', 40, 150);
    for (let i = 0; i <= 40; i++) ev('pointermove', 40 + i * 12, 150 - Math.sin(i / 3) * 50);
    ev('pointerup', 520, 150);
  };
  window.__clickIn = (selector, text) => {
    const b = [...document.querySelectorAll(selector + ' button')].find(x => x.textContent.trim().includes(text));
    if (!b) throw new Error('no button ' + text + ' in ' + selector);
    b.click();
  };
  true;
`;

async function run(win, services) {
  const out = process.env.INVOICEDESK_SMOKE_DIR;
  fs.mkdirSync(out, { recursive: true });
  const log = [];
  const origPush = log.push.bind(log);
  log.push = (m) => { console.log("[smoke]", m); return origPush(m); };
  console.log("[smoke] start", out);
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    await wait(400);
    fs.writeFileSync(path.join(out, name + ".png"), (await win.webContents.capturePage()).toPNG());
    log.push("screenshot " + name);
  };
  const waitText = async (t, ms = 30000) => {
    for (let waited = 0; waited < ms; waited += 250) {
      if (await js(`document.body.innerText.includes(${JSON.stringify(t)})`)) return log.push("saw: " + t);
      await wait(250);
    }
    throw new Error(`waited for "${t}" but it never appeared`);
  };
  const expectText = async (t) => {
    const body = await js("document.body.innerText");
    if (!body.includes(t)) throw new Error(`expected to see "${t}"`);
    log.push("saw: " + t);
  };

  try {
    if (win.webContents.isLoading()) await new Promise((r) => win.webContents.once("did-finish-load", r));
    await wait(800);
    await js(HELPERS);
    await shot("01-first-run-setup");

    await js(`__set(__field('Your name'), 'Test Admin'); __set(__field('Username'), 'admin');
      __set(__field('Password'), 'smoke-pass-123'); __set(__field('Type the password again'), 'smoke-pass-123');
      __click('Create account and start');`);
    await wait(2500);
    await expectText("What would you like to do?");
    await shot("02-dashboard-empty");

    await js(`__click('New Invoice')`);
    await wait(800);
    await js(`__set(__field('Name'), 'Jane Tester'); __set(__field('Company'), 'Example Co E001');
      __set(__field('Phone'), '555-0100'); __set(__field('Address'), '1 Fake Street\\nTestville, TX 75001');
      const r = document.querySelectorAll('.items-table tbody tr')[0].querySelectorAll('input');
      __set(r[0], 'Aluminium channel letters'); __set(r[1], '36'); __set(r[2], '4250'); __set(r[3], '10'); __set(r[4], 'Net 30');
      __click('Add item');`);
    await wait(300);
    await js(`const row2 = document.querySelectorAll('.items-table tbody tr')[1];
      const r2 = row2.querySelectorAll('input');
      __select(row2.querySelector('select'), 'amount');
      __set(r2[0], 'Installation trim'); __set(r2[1], '12.5'); __set(r2[2], '800'); __set(r2[3], '500'); __set(r2[4], 'Advance');`);
    await wait(300);
    // 36 x 4250 = 153,000 - 10% = 137,700;  12.5 x 800 = 10,000 - Rs. 500 = 9,500
    for (const t of ["Rs. 137,700", "Rs. 9,500", "Rs. 163,000", "- Rs. 15,800", "Rs. 147,200"]) await expectText(t);
    const dollar = await js("document.body.innerText.includes('$')");
    if (dollar) throw new Error("a $ sign is still shown");
    log.push("no $ sign on screen");
    await js(`__set(document.querySelector('#advance-amount'), '50000')`);
    await wait(300);
    await expectText("Rs. 97,200"); // Remaining = 147,200 - 50,000, live
    log.push("Remaining updates live from Paid / Advance");
    await js(`document.querySelector('.items-table').scrollIntoView({ block: 'start' })`);
    await shot("03-new-invoice");

    // signatures: blank by default, saved-signature box disabled (none saved yet); customer box has nothing to fill in
    await expectText("Blank line (sign by hand)");
    const disabled = await js(`[...document.querySelectorAll('.sign-card input[type=checkbox]')][0].disabled`);
    if (!disabled) throw new Error("'Add saved company signature' should be disabled when none is saved");
    log.push("saved-signature checkbox disabled when none saved");
    const customerControls = await js(`document.querySelectorAll('.sign-card')[1].querySelectorAll('button, input').length`);
    if (customerControls !== 0) throw new Error("customer box should have no buttons or fields");
    log.push("customer box: no Sign now, no Name/Date fields");
    await js(`__clickIn('.sign-card:nth-child(1)', 'Sign now')`);
    await wait(500);
    await js(`__draw()`);
    await wait(200);
    await js(`__click('Use this signature')`);
    await wait(400);
    await js(`document.querySelectorAll('.sign-card')[0].scrollIntoView({ block: 'center' })`);
    await shot("03b-signatures");

    await js(`__actionBtn('Save')`);
    await wait(1200);
    await expectText("Invoice #1001");
    await expectText("Partially Paid");
    await shot("04-invoice-saved");

    // record a later payment by bank
    await js(`__click('Record payment')`);
    await wait(500);
    await js(`__set(__field('Amount (Rs.)'), '20000'); __select(__field('Method'), 'bank'); __set(__field('Note (optional)'), 'Second part');`);
    await shot("04b-record-payment");
    await js(`__click('Save payment')`);
    await wait(1000);
    await expectText("Rs. 77,200");
    await expectText("Bank transfer");
    log.push("payment recorded, Remaining now Rs. 77,200");
    const order = await js(`(() => {
      const cards = [...document.querySelectorAll('.editor .card')];
      const at = (test) => cards.findIndex(test);
      return {
        items: at(c => c.querySelector('.items-table')),
        payments: at(c => c.querySelector('h2')?.textContent.trim() === 'Payments'),
        signatures: at(c => c.querySelector('h2')?.textContent.trim() === 'Signatures (optional)'),
      };
    })()`);
    if (!(order.items < order.payments && order.payments < order.signatures)) throw new Error("Payments must sit after the items and before the signatures: " + JSON.stringify(order));
    log.push("Payments section is right after items/totals, before signatures");
    await js(`document.querySelector('.payments-table').scrollIntoView({ block: 'end' })`);
    await shot("04c-payments");

    await js(`__click('History')`);
    await wait(800);
    await expectText("Invoice created");
    await expectText("Payment added");
    await expectText("Old value");
    await shot("04d-history");
    await js(`document.querySelector('.modal-foot .btn').click()`);
    await wait(300);

    await js(`document.querySelector('.brand').click()`);
    await wait(800);
    await expectText("Jane Tester");
    await shot("05-dashboard-with-customer");

    await js(`document.querySelector('.row-btn').click()`);
    await wait(900);
    await expectText("Saved customer");
    await expectText("1002");
    await shot("06-invoice-from-customer");

    await js(`document.querySelector('.page-header .btn-ghost').click()`);
    await wait(500);
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Past Invoices')`);
    await wait(800);
    await expectText("1001");
    await expectText("Partially Paid");
    await shot("07-past-invoices");

    await js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Duplicate').click()`);
    await wait(900);
    await expectText("New invoice (copy)");
    await js(`__actionBtn('Save')`);
    await wait(1200);
    await expectText("Invoice #1002");
    log.push("duplicate saved as #1002");
    const inv1 = services.invoices.get(1), inv2 = services.invoices.get(2);
    if (inv1.companySignatureSource !== "drawn" || !inv1.companySignature.startsWith("data:image/png")) throw new Error("company signature not saved");
    if (inv2.companySignatureSource !== "none" || inv2.companySignature) throw new Error("a duplicate must start unsigned");
    if (inv2.paidCents !== 0) throw new Error("a duplicate must start unpaid");
    log.push("company signature saved on #1001; duplicate #1002 unsigned and unpaid");

    // cancel #1002 (never deleted)
    await js(`__click('Cancel invoice')`);
    await wait(500);
    await js(`__set(__field('Reason (required)'), 'Made by mistake')`);
    await js(`document.querySelector('.modal .btn-danger-solid').click()`);
    await wait(1000);
    await expectText("Cancelled: Made by mistake");
    await shot("07b-cancelled-invoice");
    if (services.invoices.list().length !== 2) throw new Error("cancelled invoice must stay in the list");
    log.push("invoice #1002 cancelled and kept");

    // quotation -> convert to invoice
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('New Quotation')`);
    await wait(900);
    await expectText("QUOTATION");
    await expectText("Q-1001");
    if (await js(`document.body.innerText.includes('Valid until')`)) throw new Error("quotations must not have a Valid until date");
    log.push("no Valid until on the quotation screen");
    const quoteHasPaid = await js(`!!document.querySelector('#advance-amount') || document.body.innerText.includes('Remaining')`);
    if (quoteHasPaid) throw new Error("a quotation must not show Paid / Remaining");
    await js(`__set(__field('Name'), 'Quote Person'); __set(__field('Company'), 'Example Signs Q001');
      const q = document.querySelectorAll('.items-table tbody tr')[0].querySelectorAll('input');
      __set(q[0], 'Shop front sign'); __set(q[1], '20'); __set(q[2], '1500'); __set(q[3], '5'); __set(q[4], '50% advance');`);
    await wait(300);
    await expectText("Rs. 28,500");
    await shot("08a-new-quotation");
    await js(`__actionBtn('Save')`);
    await wait(1200);
    await expectText("Quotation Q-1001");
    await js(`__click('Convert to Invoice')`);
    await wait(500);
    await js(`document.querySelector('.modal .btn-primary').click()`);
    await wait(1500);
    await expectText("Invoice #1003");
    await expectText("Made from quotation Q-1001");
    log.push("quotation Q-1001 converted to invoice #1003");
    const inv3 = services.invoices.get(3);
    if (inv3.totalCents !== 2850000 || inv3.items[0].terms !== "50% advance") throw new Error("converted invoice lost details");
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Past Quotations')`);
    await wait(800);
    await expectText("Converted");
    await expectText("Invoice #1003");
    await shot("08b-past-quotations");

    // Activity Log (Admin)
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Activity Log')`);
    await wait(900);
    await expectText("Payment added");
    await expectText("Invoice cancelled");
    await js(`__set(__field('Invoice or quotation #'), 'Q-1001'); __click('Show');`);
    await wait(800);
    await expectText("Quotation converted to invoice");
    const others = await js(`document.body.innerText.includes('Payment added')`);
    if (others) throw new Error("number filter did not filter");
    log.push("Activity Log filters by quotation number");
    await shot("08c-activity-log");

    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Settings')`);
    await wait(800);
    await shot("09-settings");
    await js(`__click('Draw with the mouse')`);
    await wait(500);
    await js(`__draw()`);
    await js(`__click('Use this signature')`);
    await wait(300);
    await js(`__click('Save settings')`);
    await wait(800);
    if (!services.settings.get("companySignature")) throw new Error("company signature not saved in settings");
    log.push("company signature saved in Settings");
    if (services.invoices.get(2).companySignature) throw new Error("saved signature must not be added automatically");
    log.push("saved signature not added to existing invoice");

    const settings = services.settings.getAll();
    const pdfs = [
      ["sample-invoice-1001-partial.pdf", services.invoices.get(1)],
      ["sample-invoice-1002-cancelled.pdf", services.invoices.get(2)],
      ["sample-quotation-Q-1001.pdf", services.quotations.get(1)],
    ];
    services.invoices.addPayment(1, 3, { date: "2026-12-09", amount: "28500", method: "cash" });
    pdfs.push(["sample-invoice-1003-paid.pdf", services.invoices.get(3)]);
    for (const [name, doc] of pdfs) {
      const bytes = await documentToPdf(doc, settings);
      const pages = (bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
      if (pages !== 1) throw new Error(`${name} has ${pages} pages, expected 1`);
      if (doc.kind === "invoice" && /class="badge|>(PAID|PARTIAL|UNPAID)</.test(renderDocumentHtml(doc, settings))) throw new Error(`${name} must not have a status badge`);
      fs.writeFileSync(path.join(out, name), bytes);
    }
    log.push("4 PDFs written, each on one A4 page; no status badge on the invoices");

    // Bulk PDF download: filter, tick rows, save them all into one folder (folder window answered by the check)
    const bulkDir = path.join(out, "bulk-pdfs");
    fs.rmSync(bulkDir, { recursive: true, force: true });
    fs.mkdirSync(bulkDir, { recursive: true });
    const { dialog } = require("electron");
    const realOpen = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [bulkDir] });
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Past Invoices')`);
    await wait(900);
    const boxes = await js(`document.querySelectorAll('tbody td.pick input[type=checkbox]').length`);
    if (boxes !== 3) throw new Error(`expected 3 row checkboxes, saw ${boxes}`);
    const offAtStart = await js(`[...document.querySelectorAll('.bulk-bar button')].find(b => b.textContent.includes('Download')).disabled`);
    if (!offAtStart) throw new Error("Download button must be off until a row is ticked");
    await js(`__select(__field('Status'), 'paid')`);
    await wait(300);
    const paidRows = await js(`document.querySelectorAll('tbody tr').length`);
    if (paidRows !== 1) throw new Error(`Paid filter shows ${paidRows} rows, expected 1`);
    await js(`document.querySelector('th.pick input').click()`);
    await wait(200);
    await expectText("1 invoice selected");
    await js(`__click('Clear filters')`);
    await wait(300);
    await js(`document.querySelector('input[aria-label="Select invoice 1001"]').click()`);
    await wait(200);
    await expectText("2 invoices selected");
    await shot("12-bulk-select");
    await js(`__click('Download 2 PDFs')`);
    await waitText("2 PDFs saved in");
    const saved = fs.readdirSync(bulkDir).sort();
    if (saved.length !== 2 || !saved[0].startsWith("Invoice 1001") || !saved[1].startsWith("Invoice 1003")) throw new Error("bulk saved: " + saved.join(", "));
    for (const f of saved) {
      const head = fs.readFileSync(path.join(bulkDir, f)).subarray(0, 5).toString();
      if (head !== "%PDF-") throw new Error(f + " is not a PDF");
    }
    log.push("bulk download: Paid filter + Select all + one ticked row saved 2 PDFs: " + saved.join(", "));
    await shot("12b-bulk-saved");
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Past Quotations')`);
    await wait(900);
    await js(`document.querySelector('th.pick input').click()`);
    await wait(200);
    await js(`__click('Download 1 PDF')`);
    await waitText("1 PDF saved in");
    if (!fs.readdirSync(bulkDir).some((f) => f.startsWith("Quotation Q-1001"))) throw new Error("quotation bulk PDF missing");
    log.push("bulk download works on Past Quotations too");
    dialog.showOpenDialog = realOpen;
    await js(`document.querySelector('.brand').click()`);
    await wait(500);
    await js(`__click('Settings')`); // the lock check below expects to come back to Settings
    await wait(900);

    await js(`__click('Lock')`);
    await wait(900);
    await expectText("Locked");
    await shot("10-locked");
    await js(`__set(__field('Password'), 'wrong-password'); __click('Unlock');`);
    await wait(1500);
    await expectText("Wrong password.");
    await js(`__set(__field('Password'), 'smoke-pass-123'); __click('Unlock');`);
    await wait(1500);
    await expectText("Backup and Restore");
    log.push("unlock ok");

    // Staff: can view and record payments, cannot edit saved invoices or see the Activity Log
    await services.auth.createUser(1, { username: "sam", displayName: "Sam Staff", password: "staff-pass-123", role: "staff" });
    await js(`__click('Sign out')`);
    await wait(900);
    await js(`__set(__field('Username'), 'sam'); __set(__field('Password'), 'staff-pass-123'); document.querySelector('form button.btn-primary').click();`);
    await wait(2000);
    await expectText("(Staff)");
    if (await js(`document.body.innerText.includes('Activity Log')`)) throw new Error("Staff must not see the Activity Log");
    log.push("Staff: no Activity Log tile");
    await js(`__click('Past Invoices')`);
    await wait(800);
    await js(`[...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Open')[2].click()`);
    await wait(1000);
    await expectText("Invoice #1001");
    await expectText("can only be changed by an Admin");
    const staffSave = await js(`[...document.querySelectorAll('.action-bar button')].some(b => b.textContent.trim() === 'Save')`);
    const staffInputsLocked = await js(`document.querySelector('.items-table input').matches(':disabled')`);
    const staffCancel = await js(`document.body.innerText.includes('Cancel invoice')`);
    if (staffSave || !staffInputsLocked || staffCancel) throw new Error("Staff must not be able to edit or cancel a saved invoice");
    await expectText("Record payment");
    log.push("Staff: saved invoice is view only, Record payment still available");
    await shot("11-staff-view-only");
    await js(`__click('Sign out')`);
    await wait(800);

    log.push("RESULT: PASS");
  } catch (err) {
    log.push("RESULT: FAIL " + err.message);
    try {
      fs.writeFileSync(path.join(out, "failure.png"), (await win.webContents.capturePage()).toPNG());
    } catch {
      /* window gone */
    }
  }
  fs.writeFileSync(path.join(out, "smoke-log.txt"), log.join("\n"));
  app.quit();
}

module.exports = { run };
