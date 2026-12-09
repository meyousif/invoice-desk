"use strict";
// The only bridge between the window and the app: a fixed list of commands.

const { contextBridge, ipcRenderer } = require("electron");

const CHANNELS = new Set([
  "auth:status", "auth:setup", "auth:login", "auth:logout", "auth:lock", "auth:unlock", "auth:activity",
  "users:list", "users:create", "users:setActive", "users:changePassword",
  "settings:get", "settings:update",
  "customers:list", "customers:create", "customers:update", "customers:delete",
  "invoices:list", "invoices:get", "invoices:nextNumber", "invoices:save", "invoices:addPayment", "invoices:cancelPayment",
  "invoices:cancel", "invoices:history",
  "quotations:list", "quotations:get", "quotations:nextNumber", "quotations:save", "quotations:convert", "quotations:cancel",
  "quotations:history",
  "audit:search", "pdf:download", "pdf:openLast", "pdf:downloadMany", "pdf:openLastFolder",
  "backup:create", "backup:restore",
]);

contextBridge.exposeInMainWorld("api", {
  invoke(channel, ...args) {
    if (!CHANNELS.has(channel)) return Promise.resolve({ ok: false, code: "FORBIDDEN", message: "Unknown command." });
    return ipcRenderer.invoke(channel, ...args);
  },
});
