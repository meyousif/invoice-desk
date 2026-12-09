import { useEffect, useState } from "react";
import { Search, FolderOpen, Copy, Download, FileText } from "lucide-react";
import { call } from "../lib/api";
import { useDebounced } from "../lib/useDebounced";
import { money, usDate } from "../lib/format";
import { useApp, PageHeader, EmptyState } from "../components/ui.jsx";
import { StatusChip } from "./DocumentEditor.jsx";
import { downloadPdf } from "./pdfActions";
import { useBulkSelection, ListFilters, BulkPdfBar, SelectAllCell, SelectCell } from "../components/BulkPdf.jsx";

export default function PastInvoices() {
  const { go, toast, settings } = useApp();
  const [search, setSearch] = useState("");
  const [list, setList] = useState(null);
  const q = useDebounced(search);
  const sel = useBulkSelection(list, "invoice");
  const cur = settings.currencySymbol;

  useEffect(() => {
    let live = true;
    call("invoices:list", q)
      .then((l) => live && setList(l))
      .catch((err) => toast(err.message, { error: true }));
    return () => {
      live = false;
    };
  }, [q, toast]);

  return (
    <div>
      <PageHeader title="Past Invoices" onBack={() => go("dashboard")} />
      <section className="card">
        <div className="search search-wide">
          <Search size={20} />
          <input placeholder="Search by invoice number, customer, company or item" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        </div>
        <ListFilters kind="invoice" sel={sel} />
        <BulkPdfBar kind="invoice" sel={sel} toast={toast} />

        {list === null ? (
          <p className="muted pad">Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState icon={<FileText size={36} />} title={q ? "No invoice matches your search" : "No invoices yet"}>
            {q ? "Try a shorter search." : "Invoices appear here after you save them."}
          </EmptyState>
        ) : sel.shown.length === 0 ? (
          <p className="muted pad">No invoice matches these filters. Press “Clear filters” to see them all.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><SelectAllCell sel={sel} /><th>Invoice #</th><th>Date</th><th>Customer</th><th className="r">Total</th><th className="r">Paid</th><th className="r">Remaining</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {sel.shown.map((inv) => (
                <tr key={inv.id} className={inv.status === "cancelled" ? "is-cancelled" : ""}>
                  <SelectCell sel={sel} id={inv.id} label={`invoice ${inv.number}`} />
                  <td><strong>{inv.number}</strong></td>
                  <td>{usDate(inv.date)}</td>
                  <td className="who">
                    {inv.company || inv.customerName}
                    {inv.company && inv.customerName && <div className="muted">{inv.customerName}</div>}
                  </td>
                  <td className="r"><strong>{money(inv.totalCents, cur)}</strong></td>
                  <td className="r">{money(inv.paidCents, cur)}</td>
                  <td className="r"><strong>{money(inv.remainingCents, cur)}</strong></td>
                  <td><StatusChip kind="invoice" doc={inv} /></td>
                  <td className="actions">
                    <button className="btn btn-sm btn-primary" onClick={() => go("invoice", { kind: "edit", id: inv.id })}><FolderOpen size={18} /> Open</button>
                    <button className="btn btn-sm" onClick={() => go("invoice", { kind: "duplicate", id: inv.id })}><Copy size={18} /> Duplicate</button>
                    <button className="btn btn-sm" onClick={() => downloadPdf("invoice", inv.id, toast)}><Download size={18} /> PDF</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
