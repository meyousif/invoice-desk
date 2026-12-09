import { useEffect, useState } from "react";
import { Search, FolderOpen, Copy, Download, FileText, FileCheck2 } from "lucide-react";
import { call } from "../lib/api";
import { useDebounced } from "../lib/useDebounced";
import { money, usDate } from "../lib/format";
import { useApp, PageHeader, EmptyState } from "../components/ui.jsx";
import { StatusChip } from "./DocumentEditor.jsx";
import { downloadPdf } from "./pdfActions";
import { useBulkSelection, ListFilters, BulkPdfBar, SelectAllCell, SelectCell } from "../components/BulkPdf.jsx";

export default function PastQuotations() {
  const { go, toast, settings, confirm } = useApp();
  const [search, setSearch] = useState("");
  const [list, setList] = useState(null);
  const q = useDebounced(search);
  const sel = useBulkSelection(list, "quotation");

  useEffect(() => {
    let live = true;
    call("quotations:list", q)
      .then((l) => live && setList(l))
      .catch((err) => toast(err.message, { error: true }));
    return () => {
      live = false;
    };
  }, [q, toast]);

  async function convert(quote) {
    const ok = await confirm({
      title: "Convert to invoice?",
      message: `A new invoice is made with all the details of quotation ${quote.label}, dated today. The quotation is then marked “Converted”.`,
      confirmLabel: "Convert to Invoice",
    });
    if (!ok) return;
    try {
      const inv = await call("quotations:convert", quote.id);
      toast(`Invoice #${inv.number} made from ${quote.label}`);
      go("invoice", { kind: "edit", id: inv.id });
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  return (
    <div>
      <PageHeader title="Past Quotations" onBack={() => go("dashboard")} actions={<button className="btn btn-primary" onClick={() => go("quotation")}>New Quotation</button>} />
      <section className="card">
        <div className="search search-wide">
          <Search size={20} />
          <input placeholder="Search by quotation number (Q-1001), customer, company or item" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        </div>
        <ListFilters kind="quotation" sel={sel} />
        <BulkPdfBar kind="quotation" sel={sel} toast={toast} />

        {list === null ? (
          <p className="muted pad">Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState icon={<FileText size={36} />} title={q ? "No quotation matches your search" : "No quotations yet"}>
            {q ? "Try a shorter search." : "Quotations appear here after you save them."}
          </EmptyState>
        ) : sel.shown.length === 0 ? (
          <p className="muted pad">No quotation matches these filters. Press “Clear filters” to see them all.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><SelectAllCell sel={sel} /><th>Quotation #</th><th>Date</th><th>Customer</th><th className="r">Total</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {sel.shown.map((qt) => (
                <tr key={qt.id} className={qt.status === "cancelled" ? "is-cancelled" : ""}>
                  <SelectCell sel={sel} id={qt.id} label={`quotation ${qt.label}`} />
                  <td><strong>{qt.label}</strong></td>
                  <td>{usDate(qt.date)}</td>
                  <td className="who">
                    {qt.company || qt.customerName}
                    {qt.company && qt.customerName && <div className="muted">{qt.customerName}</div>}
                  </td>
                  <td className="r"><strong>{money(qt.totalCents, settings.currencySymbol)}</strong></td>
                  <td>
                    <StatusChip kind="quotation" doc={qt} />
                    {qt.invoiceNumber && <div className="muted">Invoice #{qt.invoiceNumber}</div>}
                  </td>
                  <td className="actions">
                    <button className="btn btn-sm btn-primary" onClick={() => go("quotation", { kind: "edit", id: qt.id })}><FolderOpen size={18} /> Open</button>
                    {qt.status === "open" && (
                      <button className="btn btn-sm" onClick={() => convert(qt)}><FileCheck2 size={18} /> Convert to Invoice</button>
                    )}
                    <button className="btn btn-sm" onClick={() => go("quotation", { kind: "duplicate", id: qt.id })}><Copy size={18} /> Duplicate</button>
                    <button className="btn btn-sm" onClick={() => downloadPdf("quotation", qt.id, toast)}><Download size={18} /> PDF</button>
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
