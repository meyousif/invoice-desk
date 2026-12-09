import { useCallback, useEffect, useState } from "react";
import { Search, UserPlus, Pencil, Trash2, FilePlus2, UserRound } from "lucide-react";
import { call } from "../lib/api";
import { useDebounced } from "../lib/useDebounced";
import { customerLabel } from "../lib/format";
import { useApp, PageHeader, EmptyState } from "../components/ui.jsx";
import CustomerForm from "./CustomerForm.jsx";

export default function Customers() {
  const { go, toast, confirm, can } = useApp();
  const [search, setSearch] = useState("");
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null); // null | "new" | customer
  const q = useDebounced(search);

  const load = useCallback(() => {
    call("customers:list", q)
      .then(setList)
      .catch((err) => toast(err.message, { error: true }));
  }, [q, toast]);
  useEffect(load, [load]);

  async function remove(c) {
    const ok = await confirm({
      title: "Delete customer",
      message: `Delete ${customerLabel(c)}? Their past invoices are kept and still show their details.`,
      confirmLabel: "Delete customer",
      danger: true,
    });
    if (!ok) return;
    try {
      await call("customers:delete", c.id);
      toast("Customer deleted");
      load();
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  return (
    <div>
      <PageHeader
        title="Customers"
        onBack={() => go("dashboard")}
        actions={
          <button className="btn btn-primary btn-lg" onClick={() => setEditing("new")}>
            <UserPlus size={22} /> Add customer
          </button>
        }
      />
      <section className="card">
        <div className="search search-wide">
          <Search size={20} />
          <input placeholder="Search by name, company, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        </div>

        {list === null ? (
          <p className="muted pad">Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState icon={<UserRound size={36} />} title={q ? "No customer matches your search" : "No customers yet"}>
            {q ? "Try a shorter search." : "Click “Add customer” to add your first one."}
          </EmptyState>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Customer</th><th>Phone</th><th>Email</th><th className="r">Invoices</th><th /></tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name || c.company}</strong>
                    {c.name && c.company && <div className="muted">{c.company}</div>}
                  </td>
                  <td>{c.phone}</td>
                  <td>{c.email}</td>
                  <td className="r">{c.invoiceCount}</td>
                  <td className="actions">
                    <button className="btn btn-sm btn-primary" onClick={() => go("invoice", { kind: "new", customer: c })}>
                      <FilePlus2 size={18} /> New invoice
                    </button>
                    {can("customers.edit") && (
                      <>
                        <button className="btn btn-sm" onClick={() => setEditing(c)}>
                          <Pencil size={18} /> Edit
                        </button>
                        <button className="btn btn-sm btn-danger" onClick={() => remove(c)}>
                          <Trash2 size={18} /> Delete
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing && (
        <CustomerForm
          customer={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast("Customer saved");
            load();
          }}
        />
      )}
    </div>
  );
}
