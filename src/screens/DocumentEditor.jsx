import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Save, Download, UserCheck, History, Ban, FileCheck2, Lock } from "lucide-react";
import { call } from "../lib/api";
import { money, lineAmounts, todayIso, toCents, PAYMENT_METHODS, PAYMENT_STATUS, QUOTE_STATUS, CANCELLED } from "../lib/format";
import { useApp, Field, PageHeader } from "../components/ui.jsx";
import ReasonDialog from "../components/ReasonDialog.jsx";
import CustomerPicker from "./CustomerPicker.jsx";
import SignaturesCard from "./SignaturesCard.jsx";
import PaymentsCard from "./PaymentsCard.jsx";
import HistoryModal from "./HistoryModal.jsx";
import { downloadPdf } from "./pdfActions";

const BILL_FIELDS = ["name", "company", "phone", "email", "address"];
const emptyItem = () => ({ description: "", qty: "", price: "", discountType: "percent", discount: "", terms: "" });
const emptyBill = () => ({ name: "", company: "", phone: "", email: "", address: "" });
const NO_SIGNATURES = { companySignatureSource: "none", companySignature: "" };
const pickBill = (c) => Object.fromEntries(BILL_FIELDS.map((k) => [k, c?.[k] || ""]));
const centsToText = (c) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));

const KIND = {
  invoice: { word: "invoice", Word: "Invoice", title: "INVOICE", api: "invoices", list: "history" },
  quotation: { word: "quotation", Word: "Quotation", title: "QUOTATION", api: "quotations", list: "quotes" },
};

/** Turn a saved document into what the form edits (numbers become text in the boxes). */
function toForm(doc) {
  return {
    id: doc.id,
    number: doc.number,
    label: doc.label,
    date: doc.date,
    customerId: doc.customerId,
    bill: pickBill(doc.bill),
    shipTo: doc.shipTo,
    notes: doc.notes,
    companySignatureSource: doc.companySignatureSource || "none",
    companySignature: doc.companySignature || "",
    items: doc.items.map((it) => ({
      description: it.description,
      qty: String(it.qty),
      price: centsToText(it.priceCents),
      discountType: it.discountType,
      discount: it.discountType === "percent" ? (it.discountPercent ? String(it.discountPercent) : "") : it.discountCents ? centsToText(it.discountCents) : "",
      terms: it.terms,
    })),
  };
}

function useDocument(kind, mode, settings) {
  const [saved, setSaved] = useState(null); // the stored copy (status, payments, ...)
  const [form, setForm] = useState(null);
  const [nextNumber, setNextNumber] = useState(null);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        let f;
        if (mode.kind === "edit" || mode.kind === "duplicate") {
          const doc = await call(`${KIND[kind].api}:get`, mode.id);
          f = toForm(doc);
          if (mode.kind === "edit") setSaved(doc);
          // a copy is a new document: new number, today's date, unsigned
          else Object.assign(f, { id: null, number: null, label: null, date: todayIso(), ...NO_SIGNATURES });
        } else {
          f = { id: null, number: null, date: todayIso(), customerId: mode.customer?.id || null, bill: pickBill(mode.customer),
            shipTo: "", notes: settings.defaultNotes, items: [emptyItem()], ...NO_SIGNATURES };
        }
        if (kind === "invoice") f.advance = { amount: "", method: "cash" };
        if (f.items.length === 0) f.items.push(emptyItem());
        if (!live) return;
        setForm(f);
        if (!f.id) setNextNumber(await call(`${KIND[kind].api}:nextNumber`));
      } catch (err) {
        if (live) setFailed(err.message);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per document opened
  }, [mode, kind]);

  return { saved, setSaved, form, setForm, nextNumber, failed };
}

export default function DocumentEditor({ kind, mode }) {
  const { settings, go, toast, confirm, can } = useApp();
  const K = KIND[kind];
  const { saved, setSaved, form, setForm, nextNumber, failed } = useDocument(kind, mode, settings);
  const [savedCustomer, setSavedCustomer] = useState(mode.customer ? pickBill(mode.customer) : null);
  const [updateCustomer, setUpdateCustomer] = useState(false);
  const [differentShip, setDifferentShip] = useState(null);
  const [dirty, setDirty] = useState(mode.kind === "duplicate");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (failed) {
      toast(failed, { error: true });
      go(K.list);
    }
  }, [failed, toast, go, K.list]);

  useEffect(() => {
    if (form && differentShip === null) setDifferentShip(!!form.shipTo);
    if (form?.customerId && !savedCustomer && saved) setSavedCustomer(pickBill(saved.bill));
  }, [form, differentShip, savedCustomer, saved]);

  const totals = useMemo(() => {
    if (!form) return { lines: [], subtotal: 0, discount: 0, grand: 0 };
    const lines = form.items.map(lineAmounts);
    const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
    return { lines, subtotal: sum("grossCents"), discount: sum("discountCents"), grand: sum("totalCents") };
  }, [form]);

  const customerEdited = useMemo(
    () => !!(form?.customerId && savedCustomer && BILL_FIELDS.some((k) => (form.bill[k] || "").trim() !== (savedCustomer[k] || "").trim())),
    [form, savedCustomer]
  );

  if (!form) return <p className="muted">Loading…</p>;

  const cur = settings.currencySymbol;
  const isSaved = !!form.id;
  const closed = saved && (saved.status === "cancelled" || saved.status === "converted");
  const readOnly = isSaved && (closed || !can("docs.edit"));
  const lockReason = !readOnly
    ? ""
    : saved?.status === "cancelled"
      ? `This ${K.word} is cancelled. It is kept in the record and cannot be changed.`
      : saved?.status === "converted"
        ? `This quotation was turned into invoice #${saved.convertedInvoice?.number}, so it cannot be changed.`
        : `Saved ${K.word}s can only be changed by an Admin. You can still download the PDF${kind === "invoice" ? " and record payments" : ""}.`;

  const change = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };
  const setBill = (k) => (e) => change({ bill: { ...form.bill, [k]: e.target.value } });
  const setItem = (i, k) => (e) => change({ items: form.items.map((it, j) => (j === i ? { ...it, [k]: e.target.value } : it)) });
  const addItem = () => change({ items: [...form.items, emptyItem()] });
  const removeItem = (i) => {
    const items = form.items.filter((_, j) => j !== i);
    change({ items: items.length ? items : [emptyItem()] });
  };

  function pickCustomer(c) {
    change({ customerId: c.id, bill: pickBill(c) });
    setSavedCustomer(pickBill(c));
    setUpdateCustomer(false);
  }

  function clearCustomer() {
    change({ customerId: null, bill: emptyBill() });
    setSavedCustomer(null);
    setUpdateCustomer(false);
  }

  function afterSave(doc) {
    setSaved(doc);
    setForm(toForm(doc));
    setSavedCustomer(doc.customerId ? (customerEdited && !updateCustomer ? savedCustomer : pickBill(doc.bill)) : null);
    setUpdateCustomer(false);
    setDirty(false);
  }

  async function save() {
    setError("");
    setBusy(true);
    try {
      const doc = await call(`${K.api}:save`, {
        id: form.id || undefined,
        date: form.date,
        customerId: form.customerId || undefined,
        bill: form.bill,
        shipTo: differentShip ? form.shipTo : "",
        notes: form.notes,
        items: form.items,
        companySignatureSource: form.companySignatureSource,
        companySignature: form.companySignatureSource === "drawn" ? form.companySignature : "",
        updateCustomer: customerEdited && updateCustomer,
        advance: kind === "invoice" && !form.id ? form.advance : undefined,
      });
      afterSave(doc);
      return doc;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const docName = (doc) => (kind === "invoice" ? `Invoice #${doc.number}` : `Quotation ${doc.label}`);

  async function saveOnly() {
    const doc = await save();
    if (doc) toast(`${docName(doc)} saved`);
  }

  async function saveAndPdf() {
    const doc = await save();
    if (doc) await downloadPdf(kind, doc.id, toast);
  }

  async function convert() {
    if (dirty && !readOnly) return setError("Please save your changes first, then convert.");
    const ok = await confirm({
      title: "Convert to invoice?",
      message: `A new invoice is made with all the details of ${docName(saved)}, dated today. The quotation is then marked “Converted”.`,
      confirmLabel: "Convert to Invoice",
    });
    if (!ok) return;
    try {
      const inv = await call("quotations:convert", saved.id);
      toast(`Invoice #${inv.number} made from ${saved.label}`);
      go("invoice", { kind: "edit", id: inv.id });
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  async function back() {
    if (dirty && !readOnly && !(await confirm({ title: "Leave without saving?", message: `Your changes to this ${K.word} are not saved yet.`, confirmLabel: "Leave without saving", danger: true }))) return;
    go(mode.kind === "new" ? "dashboard" : K.list);
  }

  const title = isSaved ? docName(form) : mode.kind === "duplicate" ? `New ${K.word} (copy)` : `New ${K.word}`;
  const advanceCents = kind === "invoice" && !isSaved ? toCents(form.advance.amount) : 0;
  const paidCents = isSaved && kind === "invoice" ? saved.paidCents : advanceCents;
  const remainingCents = Math.max(totals.grand, 0) - paidCents;

  return (
    <div className="editor">
      <PageHeader
        title={title}
        subtitle={isSaved ? (readOnly ? "Saved. View only." : "Saved. Changes are kept when you press Save.") : "Not saved yet."}
        onBack={back}
        actions={isSaved && <StatusChip kind={kind} doc={saved} />}
      />

      {lockReason && <p className="lock-note"><Lock size={18} /> {lockReason}</p>}
      {saved?.fromQuotation && <p className="muted">Made from quotation Q-{saved.fromQuotation.number}.</p>}

      <fieldset className="plain-fieldset" disabled={readOnly}>
        <section className="card invoice-head">
          <div className="ih-company">
            <strong>{settings.companyName}</strong>
            <span className="muted pre">{settings.companyAddress}</span>
          </div>
          <div className="ih-title">{K.title}</div>
          <div className="ih-meta">
            <div className="ih-number">
              <span className="field-label">{K.Word} #</span>
              <strong>{isSaved ? form.label || form.number : nextNumber === null ? "…" : kind === "quotation" ? `Q-${nextNumber}` : nextNumber}</strong>
              {!isSaved && <span className="field-hint">given when you save</span>}
            </div>
            <Field label="Date">
              <input type="date" value={form.date} onChange={(e) => change({ date: e.target.value })} required />
            </Field>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Bill to</h2>
            {form.customerId ? (
              <div className="row">
                <span className="chip chip-ok"><UserCheck size={18} /> Saved customer</span>
                {!readOnly && <button className="btn btn-sm" onClick={clearCustomer}>Choose another</button>}
              </div>
            ) : (
              <span className="chip">New customers are saved automatically</span>
            )}
          </div>
          {!form.customerId && !readOnly && <CustomerPicker onPick={pickCustomer} />}
          <div className="grid-3 mt">
            <Field label="Name"><input value={form.bill.name} onChange={setBill("name")} maxLength={120} /></Field>
            <Field label="Company"><input value={form.bill.company} onChange={setBill("company")} maxLength={120} /></Field>
            <Field label="Phone"><input value={form.bill.phone} onChange={setBill("phone")} maxLength={60} /></Field>
            <Field label="Email"><input type="email" value={form.bill.email} onChange={setBill("email")} maxLength={120} /></Field>
            <Field label="Address" className="span-2">
              <textarea rows={2} value={form.bill.address} onChange={setBill("address")} maxLength={400} />
            </Field>
          </div>
          {customerEdited && can("customers.edit") && (
            <label className="check mt">
              <input type="checkbox" checked={updateCustomer} onChange={(e) => setUpdateCustomer(e.target.checked)} />
              Also update this customer's saved details with these changes
            </label>
          )}
          <label className="check mt">
            <input type="checkbox" checked={!!differentShip} onChange={(e) => { setDifferentShip(e.target.checked); setDirty(true); }} />
            Ship to a different address
          </label>
          {differentShip && (
            <Field label="Ship to" className="mt">
              <textarea rows={2} value={form.shipTo} onChange={(e) => change({ shipTo: e.target.value })} maxLength={400} />
            </Field>
          )}
        </section>

        <section className="card">
          <h2>Items</h2>
          <table className="items-table">
            <thead>
              <tr>
                <th className="col-desc">Description</th>
                <th className="col-num">Qty (ft)</th>
                <th className="col-num">Price per ft</th>
                <th className="col-disc">Discount</th>
                <th className="col-total">Total Amount</th>
                <th className="col-terms">Terms</th>
                <th className="col-x" />
              </tr>
            </thead>
            <tbody>
              {form.items.map((it, i) => {
                const line = totals.lines[i];
                return (
                  <tr key={i}>
                    <td><input value={it.description} onChange={setItem(i, "description")} placeholder="What is it?" aria-label={`Item ${i + 1} description`} maxLength={1000} /></td>
                    <td><input inputMode="decimal" value={it.qty} onChange={setItem(i, "qty")} placeholder="0" className="num" aria-label={`Item ${i + 1} quantity in feet`} /></td>
                    <td><input inputMode="decimal" value={it.price} onChange={setItem(i, "price")} placeholder="0" className="num" aria-label={`Item ${i + 1} price per foot`} /></td>
                    <td>
                      <div className="disc">
                        <input inputMode="decimal" value={it.discount} onChange={setItem(i, "discount")} placeholder="0" className="num" aria-label={`Item ${i + 1} discount`} />
                        <select value={it.discountType} onChange={setItem(i, "discountType")} aria-label={`Item ${i + 1} discount type`}>
                          <option value="percent">%</option>
                          <option value="amount">{cur.trim()}</option>
                        </select>
                      </div>
                      {line.discountCents > 0 && !line.tooBig && <div className="disc-note">- {money(line.discountCents, cur)}</div>}
                      {line.tooBig && <div className="disc-note bad">More than the line amount</div>}
                    </td>
                    <td className="line-total">{money(Math.max(line.totalCents, 0), cur)}</td>
                    <td><input value={it.terms} onChange={setItem(i, "terms")} placeholder="e.g. Net 30" aria-label={`Item ${i + 1} terms`} maxLength={200} /></td>
                    <td>
                      {!readOnly && (
                        <button className="icon-btn icon-btn-danger" onClick={() => removeItem(i)} aria-label={`Remove item ${i + 1}`} title="Remove this item">
                          <Trash2 size={20} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="items-foot">
            {!readOnly ? <button className="btn" onClick={addItem}><Plus size={20} /> Add item</button> : <span />}
            <div className="sums-box">
              <div className="sum-line"><span>Subtotal</span><span>{money(totals.subtotal, cur)}</span></div>
              <div className="sum-line"><span>Total Discount</span><span>{totals.discount ? "- " : ""}{money(totals.discount, cur)}</span></div>
              <div className="grand-total">
                <span>Grand Total</span>
                <strong>{money(Math.max(totals.grand, 0), cur)}</strong>
              </div>
              {kind === "invoice" && (
                <>
                  {isSaved ? (
                    <div className="sum-line paid-line"><span>Paid</span><span>{money(paidCents, cur)}</span></div>
                  ) : (
                    <div className="advance">
                      <label htmlFor="advance-amount">Paid / Advance</label>
                      <div className="disc">
                        <input id="advance-amount" inputMode="decimal" className="num" placeholder="0" value={form.advance.amount}
                          onChange={(e) => change({ advance: { ...form.advance, amount: e.target.value } })} />
                        <select aria-label="How the advance was paid" value={form.advance.method}
                          onChange={(e) => change({ advance: { ...form.advance, method: e.target.value } })}>
                          {Object.entries(PAYMENT_METHODS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                        </select>
                      </div>
                    </div>
                  )}
                  <div className={"remaining-line" + (remainingCents < 0 ? " bad" : "")}>
                    <span>Remaining</span>
                    <strong>{remainingCents < 0 ? "More than the total" : money(remainingCents, cur)}</strong>
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

      </fieldset>

      {/* Payments sit right under the totals. Outside the locked area: Staff may still record a payment on a saved invoice. */}
      {kind === "invoice" && isSaved && <PaymentsCard invoice={saved} onChanged={(inv) => { setSaved(inv); }} />}

      <fieldset className="plain-fieldset" disabled={readOnly}>
        <SignaturesCard form={form} change={change} kind={kind} />

        <section className="card">
          <Field label={`Note to the customer (shown at the bottom of the ${K.word})`}>
            <textarea rows={3} value={form.notes} onChange={(e) => change({ notes: e.target.value })} maxLength={1000} />
          </Field>
        </section>
      </fieldset>

      {saved?.status === "cancelled" && saved.cancelReason && <p className="lock-note">Cancelled: {saved.cancelReason}</p>}

      <div className="action-bar">
        {error ? <p className="form-error" role="alert">{error}</p> : <span className="muted">{readOnly ? "View only." : dirty ? "You have unsaved changes." : "All changes saved."}</span>}
        <div className="row">
          {isSaved && <button className="btn" onClick={() => setShowHistory(true)}><History size={20} /> History</button>}
          {isSaved && !closed && can("docs.edit") && (
            <button className="btn btn-danger" onClick={() => setCancelling(true)}><Ban size={20} /> Cancel {K.word}</button>
          )}
          {kind === "quotation" && isSaved && !closed && can("docs.create") && (
            <button className="btn" onClick={convert}><FileCheck2 size={20} /> Convert to Invoice</button>
          )}
          {saved?.status === "converted" && saved.convertedInvoice && (
            <button className="btn" onClick={() => go("invoice", { kind: "edit", id: saved.convertedInvoice.id })}>Open invoice #{saved.convertedInvoice.number}</button>
          )}
          {readOnly ? (
            <button className="btn btn-primary btn-lg" onClick={() => downloadPdf(kind, saved.id, toast)}><Download size={22} /> Download PDF</button>
          ) : (
            <>
              <button className="btn btn-lg" onClick={saveOnly} disabled={busy}><Save size={22} /> Save</button>
              <button className="btn btn-primary btn-lg" onClick={saveAndPdf} disabled={busy}>
                <Download size={22} /> {busy ? "Saving…" : "Save & Download PDF"}
              </button>
            </>
          )}
        </div>
      </div>

      {showHistory && <HistoryModal kind={kind} id={saved.id} title={docName(saved)} onClose={() => setShowHistory(false)} />}
      {cancelling && (
        <ReasonDialog
          title={`Cancel ${docName(saved)}?`}
          message={`It will be marked “Cancelled”. It is not deleted: it stays in Past ${K.Word}s and in the history.`}
          confirmLabel={`Cancel ${K.word}`}
          onClose={() => setCancelling(false)}
          onConfirm={async (reason) => {
            const doc = await call(`${K.api}:cancel`, saved.id, reason);
            setCancelling(false);
            afterSave(doc);
            toast(`${docName(doc)} cancelled`);
          }}
        />
      )}
    </div>
  );
}

export function StatusChip({ kind, doc }) {
  if (!doc) return null;
  const s = doc.status === "cancelled" ? CANCELLED : kind === "invoice" ? PAYMENT_STATUS[doc.paymentStatus] : QUOTE_STATUS[doc.status];
  if (!s) return null;
  return <span className={"chip " + s.cls}>{s.label}</span>;
}
