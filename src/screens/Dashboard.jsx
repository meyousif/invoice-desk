import { useEffect, useState } from "react";
import { FilePlus2, FileSignature, Users, FolderOpen, Files, Settings as SettingsIcon, Search, ChevronRight, UserRound, ScrollText } from "lucide-react";
import { call } from "../lib/api";
import { useDebounced } from "../lib/useDebounced";
import { customerLabel } from "../lib/format";
import { useApp, EmptyState } from "../components/ui.jsx";

const TILES = [
  { name: "invoice", label: "New Invoice", help: "Start a new invoice", Icon: FilePlus2, primary: true },
  { name: "quotation", label: "New Quotation", help: "Give a customer a price", Icon: FileSignature, primary: true },
  { name: "history", label: "Past Invoices", help: "Find, open, record payments", Icon: FolderOpen },
  { name: "quotes", label: "Past Quotations", help: "Open or convert to invoice", Icon: Files },
  { name: "customers", label: "Customers", help: "Your saved customers", Icon: Users },
  { name: "settings", label: "Settings", help: "Company details, logo, backup", Icon: SettingsIcon },
  { name: "activity", label: "Activity Log", help: "Who changed what, and when", Icon: ScrollText, permission: "audit.read" },
];

export default function Dashboard() {
  const { go, user, toast, can } = useApp();
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState(null);
  const q = useDebounced(search);

  useEffect(() => {
    let live = true;
    call("customers:list", q)
      .then((list) => live && setCustomers(list))
      .catch((err) => toast(err.message, { error: true }));
    return () => {
      live = false;
    };
  }, [q, toast]);

  return (
    <div className="dashboard">
      <h1 className="welcome">Hello, {user.displayName.split(" ")[0]}. What would you like to do?</h1>

      <div className="tiles">
        {TILES.filter((t) => !t.permission || can(t.permission)).map(({ name, label, help, Icon, primary }) => (
          <button key={name} className={"tile" + (primary ? " tile-primary" : "")} onClick={() => go(name)}>
            <Icon size={40} strokeWidth={1.8} />
            <span className="tile-label">{label}</span>
            <span className="tile-help">{help}</span>
          </button>
        ))}
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Customers</h2>
            <p className="muted">Click a customer to start a new invoice with their details already filled in.</p>
          </div>
          <div className="search">
            <Search size={20} />
            <input placeholder="Search by name, company, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        {customers === null ? (
          <p className="muted pad">Loading…</p>
        ) : customers.length === 0 ? (
          <EmptyState icon={<UserRound size={36} />} title={q ? "No customer matches your search" : "No customers yet"}>
            {q ? "Try a shorter search." : "Customers are saved automatically the first time you make an invoice for them."}
          </EmptyState>
        ) : (
          <ul className="rows">
            {customers.map((c) => (
              <li key={c.id}>
                <button className="row-btn" onClick={() => go("invoice", { kind: "new", customer: c })}>
                  <span className="avatar">{(c.name || c.company).charAt(0).toUpperCase()}</span>
                  <span className="row-main">
                    <strong>{customerLabel(c)}</strong>
                    <span className="muted">{[c.phone, c.email].filter(Boolean).join("  ·  ") || "No phone or email"}</span>
                  </span>
                  <span className="row-cta">
                    New invoice <ChevronRight size={20} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
