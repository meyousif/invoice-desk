"use strict";
// Append-only history of everything that changes: who, when, what, and old vs new values.
// The database itself refuses to change or delete a history row (see migration 4),
// and the app has no command that would try.

const v = require("../validate");

const MAX_VALUE_CHARS = 2000;
const PAGE_LIMIT = 500;

const shorten = (x) => {
  const s = x === null || x === undefined ? "" : String(x);
  return s.length > MAX_VALUE_CHARS ? s.slice(0, MAX_VALUE_CHARS) + "…" : s;
};

/** Compare two flat objects of display values; returns [{ field, from, to }] for the ones that differ. */
function diff(before, after) {
  const out = [];
  for (const field of Object.keys(after)) {
    const from = shorten(before[field]);
    const to = shorten(after[field]);
    if (from !== to) out.push({ field, from, to });
  }
  return out;
}

const toEntry = (r) => ({
  id: r.id,
  at: r.at,
  userId: r.user_id,
  userName: r.user_name || "",
  action: r.action,
  details: r.details,
  entityType: r.entity_type,
  entityId: r.entity_id,
  changes: r.changes ? JSON.parse(r.changes) : [],
});

function createAudit(db, now = () => Date.now()) {
  const SELECT = `SELECT a.*, u.display_name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id`;

  return {
    /** opts: { entityType, entityId, changes: [{ field, from, to }] } */
    write(userId, action, details = "", opts = {}) {
      const changes = Array.isArray(opts.changes) && opts.changes.length ? JSON.stringify(opts.changes) : "";
      db.run(
        "INSERT INTO audit_log (user_id, action, details, at, entity_type, entity_id, changes) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [userId ?? null, action, String(details).slice(0, 500), new Date(now()).toISOString(), opts.entityType || "", opts.entityId ?? null, changes]
      );
    },

    /** The history of one invoice or quotation, oldest first. */
    forRecord(entityType, entityId) {
      if (!["invoice", "quotation"].includes(entityType)) return [];
      return db
        .all(`${SELECT} WHERE a.entity_type = ? AND a.entity_id = ? ORDER BY a.id`, [entityType, v.id(entityId)])
        .map(toEntry);
    },

    /** The Activity Log, newest first. filters: { userId, from, to, entityType, entityId } */
    search(filters = {}) {
      v.plainObject(filters, "Filters");
      const where = [];
      const params = [];
      if (filters.userId) {
        where.push("a.user_id = ?");
        params.push(v.id(filters.userId, "User"));
      }
      if (filters.from) {
        where.push("a.at >= ?");
        params.push(new Date(v.isoDate(filters.from, "From date") + "T00:00:00").toISOString());
      }
      if (filters.to) {
        where.push("a.at < ?");
        const end = new Date(v.isoDate(filters.to, "To date") + "T00:00:00");
        end.setDate(end.getDate() + 1);
        params.push(end.toISOString());
      }
      if (filters.entityType) {
        where.push("a.entity_type = ? AND a.entity_id = ?");
        params.push(String(filters.entityType), filters.entityId ? v.id(filters.entityId) : -1);
      }
      const sql = `${SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY a.id DESC LIMIT ${PAGE_LIMIT}`;
      return db.all(sql, params).map(toEntry);
    },
  };
}

module.exports = { createAudit, diff };
