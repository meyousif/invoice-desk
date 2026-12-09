"use strict";
// Backup = a copy of the whole database file. Restore checks the file first and keeps
// a safety copy of the current data before replacing it.

const fs = require("fs");
const path = require("path");
const { Database } = require("../db/database");
const { CURRENT_VERSION } = require("../db/migrations");
const { AppError } = require("../errors");

const REQUIRED_TABLES = ["users", "settings", "customers", "invoices", "invoice_items"];
const SQLITE_HEADER = "SQLite format 3\u0000";

/** Returns a short summary of the backup, or throws if it is not one of ours. */
async function inspectBackup(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100 || buffer.subarray(0, 16).toString("latin1") !== SQLITE_HEADER) {
    throw new AppError("INVALID", "This file is not an Invoice Desk backup.");
  }
  let probe;
  try {
    probe = await Database.fromBuffer(buffer);
    const tables = probe.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
    if (!REQUIRED_TABLES.every((t) => tables.includes(t))) throw new Error("missing tables");
    const version = probe.get("PRAGMA user_version").user_version;
    if (version > CURRENT_VERSION) {
      throw new AppError("INVALID", "This backup was made by a newer version of Invoice Desk. Please update the app first.");
    }
    const count = (t) => probe.get(`SELECT COUNT(*) AS n FROM ${t}`).n;
    const admins = probe.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;
    if (admins < 1) throw new AppError("INVALID", "This backup has no active administrator account, so it cannot be used.");
    return { invoices: count("invoices"), customers: count("customers"), users: count("users") };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("INVALID", "This file is not an Invoice Desk backup, or it is damaged.");
  } finally {
    if (probe) probe.close();
  }
}

function createBackup(db, audit, dataDir, now = () => Date.now()) {
  const stamp = () => new Date(now()).toISOString().replace(/[:.]/g, "-");

  return {
    inspect: inspectBackup,

    exportBytes(actorId) {
      db.transaction(() => audit.write(actorId, "backup.created"));
      return db.exportBytes();
    },

    /** Replace all data with the backup. A copy of the current data is kept in the "safety-copies" folder. */
    async restore(actorId, buffer) {
      const summary = await inspectBackup(buffer);
      const safetyDir = path.join(dataDir, "safety-copies");
      fs.mkdirSync(safetyDir, { recursive: true });
      fs.writeFileSync(path.join(safetyDir, `before-restore-${stamp()}.sqlite`), db.exportBytes());
      db.replaceWith(buffer);
      db.transaction(() => audit.write(null, "backup.restored", `by user id ${actorId}`));
      return summary;
    },
  };
}

module.exports = { createBackup, inspectBackup };
