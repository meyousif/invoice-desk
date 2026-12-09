import { useMemo, useState } from "react";
import { Download, RotateCcw, X } from "lucide-react";
import { call } from "../lib/api";
import { filterDocuments } from "../lib/listFilters.mjs";
import { Field } from "./ui.jsx";

const NO_FILTER = { status: "", from: "", to: "" };

const STATUS_OPTIONS = {
  invoice: [["unpaid", "Unpaid"], ["partial", "Partially Paid"], ["paid", "Paid"], ["cancelled", "Cancelled"]],
  quotation: [["open", "Open"], ["converted", "Converted"], ["cancelled", "Cancelled"]],
};

/** Filters plus ticked rows for a Past Invoices / Past Quotations list. */
export function useBulkSelection(list, kind) {
  const [filters, setFilters] = useState(NO_FILTER);
  const [selected, setSelected] = useState(() => new Set());
  const shown = useMemo(() => filterDocuments(list || [], kind, filters), [list, kind, filters]);
  const allShownTicked = shown.length > 0 && shown.every((d) => selected.has(d.id));

  const toggle = (id) =>
    setSelected((old) => {
      const next = new Set(old);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const toggleAllShown = () =>
    setSelected((old) => {
      const next = new Set(old);
      shown.forEach((d) => (allShownTicked ? next.delete(d.id) : next.add(d.id)));
      return next;
    });
  const clear = () => setSelected(new Set());
  // only rows that are still in the list count (a search may have hidden some)
  const ids = (list || []).filter((d) => selected.has(d.id)).map((d) => d.id);

  return { filters, setFilters, shown, selected, ids, toggle, toggleAllShown, allShownTicked, clear };
}

export function ListFilters({ kind, sel }) {
  const { filters, setFilters } = sel;
  const set = (key) => (e) => setFilters({ ...filters, [key]: e.target.value });
  const active = filters.status || filters.from || filters.to;
  return (
    <div className="filters list-filters">
      <Field label="Status">
        <select value={filters.status} onChange={set("status")} aria-label="Filter by status">
          <option value="">All</option>
          {STATUS_OPTIONS[kind].map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </Field>
      <Field label="From date"><input type="date" value={filters.from} onChange={set("from")} aria-label="From date" /></Field>
      <Field label="To date"><input type="date" value={filters.to} onChange={set("to")} aria-label="To date" /></Field>
      {active && (
        <div className="row filter-buttons">
          <button type="button" className="btn" onClick={() => setFilters(NO_FILTER)}><RotateCcw size={20} /> Clear filters</button>
        </div>
      )}
    </div>
  );
}

/** "3 selected · Download PDFs" bar. Saves every ticked document as its own PDF in one folder. */
export function BulkPdfBar({ kind, sel, toast }) {
  const [busy, setBusy] = useState(false);
  const n = sel.ids.length;
  const word = kind === "quotation" ? "quotation" : "invoice";

  async function download() {
    setBusy(true);
    try {
      const result = await call("pdf:downloadMany", kind, sel.ids);
      if (!result) return; // Cancel in the folder window
      toast(`${result.count} PDF${result.count === 1 ? "" : "s"} saved in ${result.folder}`, {
        action: { label: "Open folder", onClick: () => call("pdf:openLastFolder").catch(() => {}) },
      });
      sel.clear();
    } catch (err) {
      toast(err.message, { error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bulk-bar" role="region" aria-label="Download several PDFs">
      <span className="bulk-count">
        {n === 0 ? `Tick the ${word}s you want, or use “Select all” in the table header.` : `${n} ${word}${n === 1 ? "" : "s"} selected`}
      </span>
      {n > 0 && <button className="btn" onClick={sel.clear} disabled={busy}><X size={18} /> Clear selection</button>}
      <button className="btn btn-primary" onClick={download} disabled={n === 0 || busy} title={n === 0 ? "Tick at least one row first" : undefined}>
        <Download size={20} /> {busy ? `Making ${n} PDF${n === 1 ? "" : "s"}…` : `Download ${n || ""} PDF${n === 1 ? "" : "s"}`.replace("  ", " ")}
      </button>
    </div>
  );
}

export function SelectAllCell({ sel }) {
  return (
    <th className="pick">
      <input type="checkbox" checked={sel.allShownTicked} onChange={sel.toggleAllShown} disabled={sel.shown.length === 0} aria-label="Select all shown" title="Select all shown" />
    </th>
  );
}

export function SelectCell({ sel, id, label }) {
  return (
    <td className="pick">
      <input type="checkbox" checked={sel.selected.has(id)} onChange={() => sel.toggle(id)} aria-label={`Select ${label}`} />
    </td>
  );
}
