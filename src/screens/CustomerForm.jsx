import { useState } from "react";
import { call } from "../lib/api";
import { Field, Modal } from "../components/ui.jsx";

const EMPTY = { name: "", company: "", phone: "", email: "", address: "" };

/** Add or edit a customer in a pop-up window. */
export default function CustomerForm({ customer, onSaved, onClose }) {
  const [form, setForm] = useState(customer ? { ...EMPTY, ...customer } : EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    setError("");
    setBusy(true);
    try {
      const data = { name: form.name, company: form.company, phone: form.phone, email: form.email, address: form.address };
      const saved = customer ? await call("customers:update", customer.id, data) : await call("customers:create", data);
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={customer ? "Edit customer" : "Add customer"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save customer"}
          </button>
        </>
      }
    >
      <div className="grid-2">
        <Field label="Name"><input value={form.name} onChange={set("name")} maxLength={120} /></Field>
        <Field label="Company"><input value={form.company} onChange={set("company")} maxLength={120} /></Field>
        <Field label="Phone"><input value={form.phone} onChange={set("phone")} maxLength={60} /></Field>
        <Field label="Email"><input type="email" value={form.email} onChange={set("email")} maxLength={120} /></Field>
        <Field label="Address" className="span-2">
          <textarea rows={3} value={form.address} onChange={set("address")} maxLength={400} />
        </Field>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
