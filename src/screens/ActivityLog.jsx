import { useEffect, useState } from "react";
import { Search, RotateCcw } from "lucide-react";
import { call } from "../lib/api";
import { useApp, PageHeader, Field } from "../components/ui.jsx";
import HistoryList from "../components/HistoryList.jsx";

const EMPTY = { userId: "", from: "", to: "", number: "" };

/** Admin only: everything that happened, newest first. Read only: nothing here can be changed or deleted. */
export default function ActivityLog() {
  const { go, toast } = useApp();
  const [users, setUsers] = useState([]);
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    call("users:list").then(setUsers).catch((err) => toast(err.message, { error: true }));
  }, [toast]);

  useEffect(() => {
    let live = true;
    setError("");
    call("audit:search", { ...applied, userId: applied.userId ? Number(applied.userId) : null })
      .then((list) => live && setEntries(list))
      .catch((err) => live && (setError(err.message), setEntries([])));
    return () => {
      live = false;
    };
  }, [applied]);

  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <div>
      <PageHeader title="Activity Log" subtitle="Who did what, and when. This log cannot be edited or deleted." onBack={() => go("dashboard")} />
      <section className="card">
        <form
          className="filters"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(filters);
          }}
        >
          <Field label="User">
            <select value={filters.userId} onChange={set("userId")}>
              <option value="">Everyone</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
            </select>
          </Field>
          <Field label="From date"><input type="date" value={filters.from} onChange={set("from")} /></Field>
          <Field label="To date"><input type="date" value={filters.to} onChange={set("to")} /></Field>
          <Field label="Invoice or quotation #" hint="e.g. 1001 or Q-1001"><input value={filters.number} onChange={set("number")} maxLength={20} /></Field>
          <div className="row filter-buttons">
            <button className="btn btn-primary"><Search size={20} /> Show</button>
            <button type="button" className="btn" onClick={() => { setFilters(EMPTY); setApplied(EMPTY); }}><RotateCcw size={20} /> Clear</button>
          </div>
        </form>
      </section>
      <section className="card">
        {error && <p className="form-error">{error}</p>}
        {entries === null ? <p className="muted">Loading…</p> : <HistoryList entries={entries} showRecord />}
        {entries && entries.length >= 500 && <p className="muted">Showing the newest 500 entries. Use the filters to narrow it down.</p>}
      </section>
    </div>
  );
}
