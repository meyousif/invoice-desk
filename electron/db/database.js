"use strict";
// Small wrapper around sql.js (SQLite compiled to WebAssembly, so nothing has to be
// compiled on the user's computer). The whole database is kept in memory and written
// to one .sqlite file after every change (write to a temp file, then rename).

const fs = require("fs");
const path = require("path");
const initSqlJs = require("sql.js");
const { migrate } = require("./migrations");

let sqlModule = null;
async function loadSqlJs() {
  if (!sqlModule) {
    const wasmBinary = fs.readFileSync(require.resolve("sql.js/dist/sql-wasm.wasm"));
    sqlModule = await initSqlJs({ wasmBinary });
  }
  return sqlModule;
}

class Database {
  constructor(SQL, raw, filePath) {
    this.SQL = SQL;
    this.raw = raw;
    this.filePath = filePath;
    this.inTransaction = false;
    this.raw.exec("PRAGMA foreign_keys = ON");
  }

  /** Open (or create) the database file and bring the schema up to date. */
  static async open(filePath) {
    const SQL = await loadSqlJs();
    if (filePath) fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const data = filePath && fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    const db = new Database(SQL, new SQL.Database(data), filePath);
    migrate(db);
    db.save();
    return db;
  }

  /** Open a database from bytes without a file (used for tests and checking backups). */
  static async fromBuffer(buffer) {
    const SQL = await loadSqlJs();
    return new Database(SQL, new SQL.Database(buffer), null);
  }

  all(sql, params = []) {
    const stmt = this.raw.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  get(sql, params = []) {
    return this.all(sql, params)[0] || null;
  }

  run(sql, params = []) {
    this.raw.run(sql, params);
    return this.get("SELECT last_insert_rowid() AS id, changes() AS changes");
  }

  exec(sql) {
    this.raw.exec(sql);
  }

  /** Run fn inside one transaction; the file is saved only if everything succeeded. */
  transaction(fn) {
    if (this.inTransaction) return fn();
    this.raw.exec("BEGIN");
    this.inTransaction = true;
    try {
      const result = fn();
      this.raw.exec("COMMIT");
      this.inTransaction = false;
      this.save();
      return result;
    } catch (err) {
      this.inTransaction = false;
      this.raw.exec("ROLLBACK");
      throw err;
    }
  }

  /** The whole database as bytes (for backups). */
  exportBytes() {
    const bytes = Buffer.from(this.raw.export());
    this.raw.exec("PRAGMA foreign_keys = ON"); // export() resets connection pragmas
    return bytes;
  }

  save() {
    if (!this.filePath) return;
    const bytes = this.exportBytes();
    const tmp = this.filePath + ".tmp";
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, this.filePath);
  }

  /** Swap in a different database (restore). Everyone holding this object sees the new data. */
  replaceWith(buffer) {
    const next = new this.SQL.Database(buffer);
    this.raw.close();
    this.raw = next;
    this.raw.exec("PRAGMA foreign_keys = ON");
    migrate(this);
    this.save();
  }

  close() {
    this.raw.close();
  }
}

module.exports = { Database };
