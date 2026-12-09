import { useState } from "react";
import { Plus, Ban } from "lucide-react";
import { call } from "../lib/api";
import { money, usDate, todayIso, PAYMENT_METHODS } from "../lib/format";
import { useApp, Field, Modal } from "../components/ui.jsx";
import ReasonDialog from "../components/ReasonDialog.jsx";

/** Payments on a saved invoice: everyone may record one; only an Admin may cancel one entered by mistake. */
export default function PaymentsCard({ invoice, onChanged }) {
  const { settings, can, toast } = useApp();
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const cur = settings.currencySymbol;
  const active = invoice.status !== "cancelled";

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Payments</h2>
          <p className="muted">Every amount received for this invoice. Remaining is worked out from these.</p>
        </div>
        {active && invoice.remainingCents > 0 && (
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={20} /> Record payment</button>
        )}
      </div>
      {invoice.payments.length === 0 ? (
        <p className="muted">No payment recorded yet.</p>
      ) : (
        <table className="table payments-table">
          <thead>
            <tr><th>Date</th><th className="r">Amount</th><th>Method</th><th>Note</th><th>Recorded by</th><th /></tr>
          </thead>
          <tbody>
            {invoice.payments.map((p) => (
              <tr key={p.id} className={p.cancelled ? "is-cancelled" : ""}>
                <td>{usDate(p.date)}</td>
                <td className="r"><strong>{money(p.amountCents, cur)}</strong></td>
                <td>{PAYMENT_METHODS[p.method]}</td>
                <td>{p.note}{p.cancelled && <div className="bad-text">Cancelled: {p.cancelReason}</div>}</td>
                <td>{p.recordedBy}</td>
                <td className="actions">
                  {active && !p.cancelled && can("docs.edit") && (
                    <button className="btn btn-sm btn-danger" onClick={() => setCancelling(p)}><Ban size={18} /> Cancel</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding && (
        <AddPayment
          invoice={invoice}
          onClose={() => setAdding(false)}
          onSaved={(inv) => { setAdding(false); toast("Payment recorded"); onChanged(inv); }}
        />
      )}
      {cancelling && (
        <ReasonDialog
          title="Cancel this payment?"
          message={`${money(cancelling.amountCents, cur)} on ${usDate(cancelling.date)} will be marked cancelled. It stays in the record and Remaining goes back up.`}
          confirmLabel="Cancel payment"
          onClose={() => setCancelling(null)}
          onConfirm={async (reason) => {
            const inv = await call("invoices:cancelPayment", cancelling.id, reason);
            setCancelling(null);
            toast("Payment cancelled");
            onChanged(inv);
          }}
        />
      )}
    </section>
  );
}

function AddPayment({ invoice, onClose, onSaved }) {
  const { settings } = useApp();
  const cur = settings.currencySymbol;
  const [form, setForm] = useState({
    date: todayIso(),
    amount: String(invoice.remainingCents % 100 === 0 ? invoice.remainingCents / 100 : (invoice.remainingCents / 100).toFixed(2)),
    method: "cash",
    note: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function save() {
    setError("");
    setBusy(true);
    try {
      onSaved(await call("invoices:addPayment", invoice.id, form));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`Record payment for invoice #${invoice.number}`}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={busy}>Save payment</button></>}
    >
      <p className="muted">Remaining before this payment: <strong>{money(invoice.remainingCents, cur)}</strong></p>
      <div className="grid-2 mt">
        <Field label="Date received"><input type="date" value={form.date} onChange={set("date")} /></Field>
        <Field label={`Amount (${cur.trim()})`}><input inputMode="decimal" value={form.amount} onChange={set("amount")} /></Field>
        <Field label="Method">
          <select value={form.method} onChange={set("method")}>
            {Object.entries(PAYMENT_METHODS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
        <Field label="Note (optional)" hint="e.g. cheque number"><input value={form.note} onChange={set("note")} maxLength={200} /></Field>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
