"use strict";
// Every command the window may send. Each one names the permission it needs and is
// checked here, in the main process (hiding a button in the window is not security).
// Answers always have the shape { ok: true, data } or { ok: false, code, message }.

const fs = require("fs");
const path = require("path");
const { dialog, shell, app } = require("electron");
const { AppError, invalid } = require("./errors");
const { PERMISSIONS: P, can } = require("./services/permissions");
const { documentToPdf, pdfFileName } = require("./pdf/pdf");
const { saveManyPdfs, MAX_BULK } = require("./pdf/bulk");

function registerIpc(ipcMain, services, getWindow) {
  const { auth, settings, customers, invoices, quotations, backup, audit } = services;
  let lastPdfPath = null;
  let lastPdfFolder = app.getPath("documents");
  let lastBulkFolder = null;

  function handle(channel, permission, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (event.sender !== getWindow()?.webContents) return { ok: false, code: "FORBIDDEN", message: "Not allowed." };
      try {
        const user = permission === null ? null : auth.requirePermission(permission);
        return { ok: true, data: await fn(user, ...args) };
      } catch (err) {
        if (err instanceof AppError) return { ok: false, code: err.code, message: err.message };
        console.error(`[${channel}]`, err && err.message);
        return { ok: false, code: "ERROR", message: "Something went wrong. Please try again." };
      }
    });
  }

  // ---- sign-in (no session needed) ----
  handle("auth:status", null, () => auth.status());
  handle("auth:setup", null, (_u, data) => auth.setupAdmin(data || {}));
  handle("auth:login", null, (_u, data) => auth.login(data || {}));
  handle("auth:logout", null, () => auth.logout());
  handle("auth:lock", null, () => auth.lock());
  handle("auth:unlock", null, (_u, password) => auth.unlock(password));
  handle("auth:activity", null, () => auth.touch());

  // ---- users and passwords (Admin only; a password change needs the Admin's own current password) ----
  handle("users:list", P.USERS_MANAGE, () => auth.listUsers());
  handle("users:create", P.USERS_MANAGE, (u, data) => auth.createUser(u.id, data || {}));
  handle("users:setActive", P.USERS_MANAGE, (u, id, active) => auth.setUserActive(u.id, id, active === true));
  handle("users:changePassword", P.USERS_MANAGE, (u, data) => auth.changePassword(u.id, data || {}));

  // ---- settings ----
  handle("settings:get", P.SETTINGS_READ, () => settings.getAll());
  handle("settings:update", P.SETTINGS_WRITE, (u, changes) => settings.update(u.id, changes));

  // ---- customers (Staff may add; only Admin changes or deletes) ----
  handle("customers:list", P.CUSTOMERS_READ, (_u, search) => customers.list(search || ""));
  handle("customers:create", P.CUSTOMERS_CREATE, (u, data) => customers.create(u.id, data));
  handle("customers:update", P.CUSTOMERS_EDIT, (u, id, data) => customers.update(u.id, id, data));
  handle("customers:delete", P.CUSTOMERS_EDIT, (u, id) => customers.remove(u.id, id));

  // ---- invoices and quotations (Staff may create; only Admin changes or cancels saved ones) ----
  const saveOptions = (u) => ({ canEditCustomers: can(u.role, P.CUSTOMERS_EDIT) });
  const needEditIfSaved = (data) => {
    if (data && data.id) auth.requirePermission(P.DOCS_EDIT);
  };

  handle("invoices:list", P.DOCS_READ, (_u, search) => invoices.list(search || ""));
  handle("invoices:get", P.DOCS_READ, (_u, id) => invoices.get(id));
  handle("invoices:nextNumber", P.DOCS_READ, () => invoices.nextNumber());
  handle("invoices:save", P.DOCS_CREATE, (u, data) => {
    needEditIfSaved(data);
    return invoices.save(u.id, data, saveOptions(u));
  });
  handle("invoices:addPayment", P.DOCS_CREATE, (u, id, data) => invoices.addPayment(u.id, id, data || {}));
  handle("invoices:cancelPayment", P.DOCS_EDIT, (u, paymentId, reason) => invoices.cancelPayment(u.id, paymentId, reason));
  handle("invoices:cancel", P.DOCS_EDIT, (u, id, reason) => invoices.cancel(u.id, id, reason));
  handle("invoices:history", P.DOCS_READ, (_u, id) => audit.forRecord("invoice", id));

  handle("quotations:list", P.DOCS_READ, (_u, search) => quotations.list(search || ""));
  handle("quotations:get", P.DOCS_READ, (_u, id) => quotations.get(id));
  handle("quotations:nextNumber", P.DOCS_READ, () => quotations.nextNumber());
  handle("quotations:save", P.DOCS_CREATE, (u, data) => {
    needEditIfSaved(data);
    return quotations.save(u.id, data, saveOptions(u));
  });
  handle("quotations:convert", P.DOCS_CREATE, (u, id) => quotations.convertToInvoice(u.id, id));
  handle("quotations:cancel", P.DOCS_EDIT, (u, id, reason) => quotations.cancel(u.id, id, reason));
  handle("quotations:history", P.DOCS_READ, (_u, id) => audit.forRecord("quotation", id));

  // ---- Activity Log (Admin only; read only, nothing can change or remove history) ----
  handle("audit:search", P.AUDIT_READ, (_u, filters) => services.activity(filters || {}));

  // ---- PDF ----
  handle("pdf:download", P.DOCS_READ, async (_u, kind, id) => {
    const doc = kind === "quotation" ? quotations.get(id) : invoices.get(id);
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      title: `Save ${doc.kind} as PDF`,
      defaultPath: path.join(lastPdfFolder, pdfFileName(doc)),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return null;
    const bytes = await documentToPdf(doc, settings.getAll());
    fs.writeFileSync(filePath, bytes);
    lastPdfPath = filePath;
    lastPdfFolder = path.dirname(filePath);
    return { path: filePath };
  });

  // many at once: the person picks a folder, every chosen document is saved there as its own PDF
  handle("pdf:downloadMany", P.DOCS_READ, async (_u, kind, ids) => {
    if (!Array.isArray(ids) || ids.length === 0) throw invalid("Select at least one document first.");
    if (ids.length > MAX_BULK) throw invalid(`You can download at most ${MAX_BULK} PDFs at a time.`);
    const get = kind === "quotation" ? quotations.get : invoices.get;
    const docs = [...new Set(ids)].map((id) => get(id)); // checks every id before anything is written
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title: `Choose a folder for ${docs.length} PDF${docs.length === 1 ? "" : "s"}`,
      defaultPath: lastPdfFolder,
      properties: ["openDirectory", "createDirectory"],
    });
    if (canceled || !filePaths || !filePaths[0]) return null;
    const all = settings.getAll();
    const result = await saveManyPdfs(docs, filePaths[0], (doc) => documentToPdf(doc, all));
    lastPdfFolder = lastBulkFolder = filePaths[0];
    return { folder: result.folder, count: result.count };
  });

  // opens only the folder this app just saved PDFs into
  handle("pdf:openLastFolder", P.DOCS_READ, async () => {
    if (lastBulkFolder && fs.existsSync(lastBulkFolder)) await shell.openPath(lastBulkFolder);
    return true;
  });

  // opens only the file this app just wrote
  handle("pdf:openLast", P.DOCS_READ, async () => {
    if (lastPdfPath && fs.existsSync(lastPdfPath)) await shell.openPath(lastPdfPath);
    return true;
  });

  // ---- backup / restore (administrators) ----
  const today = () => new Date().toISOString().slice(0, 10);

  handle("backup:create", P.BACKUP, async (u) => {
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      title: "Save backup",
      defaultPath: path.join(app.getPath("documents"), `Invoice Desk backup ${today()}.sqlite`),
      filters: [{ name: "Invoice Desk backup", extensions: ["sqlite"] }],
    });
    if (canceled || !filePath) return null;
    fs.writeFileSync(filePath, backup.exportBytes(u.id));
    return { path: filePath };
  });

  handle("backup:restore", P.BACKUP, async (u) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title: "Choose a backup to restore",
      properties: ["openFile"],
      filters: [{ name: "Invoice Desk backup", extensions: ["sqlite"] }],
    });
    if (canceled || !filePaths[0]) return null;
    const buffer = fs.readFileSync(filePaths[0]);
    const summary = await backup.inspect(buffer);
    const { response } = await dialog.showMessageBox(getWindow(), {
      type: "warning",
      buttons: ["Cancel", "Replace my data"],
      defaultId: 0,
      cancelId: 0,
      title: "Restore backup",
      message: "Replace ALL current data with this backup?",
      detail:
        `The backup has ${summary.invoices} invoice(s), ${summary.customers} customer(s) and ${summary.users} user account(s).\n\n` +
        "A safety copy of your current data is kept first. After the restore you sign in again with an account from the backup.",
    });
    if (response !== 1) return null;
    await backup.restore(u.id, buffer);
    auth.endSession();
    return { restored: true, summary };
  });
}

module.exports = { registerIpc };
