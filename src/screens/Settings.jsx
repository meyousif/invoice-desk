import { useState } from "react";
import { Save, ImageUp, ImageOff, RotateCcw, DatabaseBackup, ArchiveRestore, PenLine } from "lucide-react";
import SignaturePad from "../components/SignaturePad.jsx";
import { call } from "../lib/api";
import { useApp, Field, PageHeader } from "../components/ui.jsx";
import UsersSection from "./UsersSection.jsx";
import { resizeImageToDataUrl } from "./resizeImage";

const EDITABLE = ["companyName", "companyAddress", "companyPhone", "companyEmail", "companyWebsite", "logo", "accentColor",
  "darkColor", "currencyCode", "nextInvoiceNumber", "nextQuotationNumber", "autoLockMinutes", "defaultNotes", "footerText", "companySignature"];

export default function Settings() {
  const { settings, setSettings, go, toast, can, confirm, afterRestore } = useApp();
  const [form, setForm] = useState(() => Object.fromEntries(EDITABLE.map((k) => [k, settings[k]])));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const isAdmin = can("settings.write");
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    setError("");
    setBusy(true);
    try {
      const saved = await call("settings:update", {
        ...form,
        nextInvoiceNumber: Number(form.nextInvoiceNumber),
        nextQuotationNumber: Number(form.nextQuotationNumber),
        autoLockMinutes: Number(form.autoLockMinutes),
      });
      setSettings(saved);
      toast("Settings saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function chooseLogo(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      setForm({ ...form, logo: await resizeImageToDataUrl(file) });
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  async function chooseSignature(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      setForm({ ...form, companySignature: await resizeImageToDataUrl(file, 600, 200) });
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  async function backup() {
    try {
      const res = await call("backup:create");
      if (res) toast("Backup saved: " + res.path);
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  async function restore() {
    const ok = await confirm({
      title: "Restore from a backup",
      message: "You will choose a backup file next. Before anything is replaced, the app shows what is in the backup and asks you again.",
      confirmLabel: "Choose backup file",
    });
    if (!ok) return;
    try {
      const res = await call("backup:restore");
      if (res?.restored) afterRestore();
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  const disabled = !isAdmin;

  return (
    <div className="settings">
      <PageHeader
        title="Settings"
        onBack={() => go("dashboard")}
        actions={isAdmin && (
          <button className="btn btn-primary btn-lg" onClick={save} disabled={busy}>
            <Save size={22} /> {busy ? "Saving…" : "Save settings"}
          </button>
        )}
      />
      {!isAdmin && <p className="notice">Only an administrator can change these settings.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <fieldset className="card" disabled={disabled}>
        <h2>Company details</h2>
        <p className="muted">These appear at the top of every invoice.</p>
        <div className="grid-2 mt">
          <Field label="Company name"><input value={form.companyName} onChange={set("companyName")} maxLength={120} /></Field>
          <Field label="Phone"><input value={form.companyPhone} onChange={set("companyPhone")} maxLength={60} /></Field>
          <Field label="Address"><textarea rows={3} value={form.companyAddress} onChange={set("companyAddress")} maxLength={400} /></Field>
          <div className="stack">
            <Field label="Email"><input value={form.companyEmail} onChange={set("companyEmail")} maxLength={120} /></Field>
            <Field label="Website (optional)"><input value={form.companyWebsite} onChange={set("companyWebsite")} maxLength={120} /></Field>
          </div>
        </div>
      </fieldset>

      <fieldset className="card" disabled={disabled}>
        <h2>Logo</h2>
        <div className="logo-row">
          <div className="logo-preview">{form.logo ? <img src={form.logo} alt="Company logo" /> : <span className="muted">No logo</span>}</div>
          <div className="stack">
            <label className={"btn btn-primary" + (disabled ? " is-disabled" : "")}>
              <ImageUp size={20} /> Choose logo picture
              <input type="file" accept="image/png,image/jpeg" hidden onChange={chooseLogo} disabled={disabled} />
            </label>
            <button className="btn" onClick={() => setForm({ ...form, logo: "" })}><ImageOff size={20} /> No logo</button>
            <span className="field-hint">PNG or JPG. Large pictures are made smaller automatically. Press “Save settings” after choosing.</span>
          </div>
        </div>
      </fieldset>

      <fieldset className="card" disabled={disabled}>
        <h2>Company signature (optional)</h2>
        <p className="muted">
          It is <strong>never printed automatically</strong>. On each invoice you can tick “Add saved company signature”.
          Without it, the invoice has a blank line to sign by hand.
        </p>
        <div className="logo-row">
          <div className="logo-preview sign-preview-lg">
            {form.companySignature ? <img src={form.companySignature} alt="Saved company signature" /> : <span className="muted">No signature saved</span>}
          </div>
          <div className="stack">
            <button className="btn btn-primary" onClick={() => setDrawing(true)}><PenLine size={20} /> Draw with the mouse</button>
            <label className={"btn" + (disabled ? " is-disabled" : "")}>
              <ImageUp size={20} /> Upload a picture
              <input type="file" accept="image/png,image/jpeg" hidden onChange={chooseSignature} disabled={disabled} />
            </label>
            {form.companySignature && <button className="btn btn-danger" onClick={() => setForm({ ...form, companySignature: "" })}><ImageOff size={20} /> Remove</button>}
            <span className="field-hint">Press “Save settings” after changing it.</span>
          </div>
        </div>
        {drawing && (
          <SignaturePad
            title="Saved company signature"
            onClose={() => setDrawing(false)}
            onSave={(picture) => { setForm({ ...form, companySignature: picture }); setDrawing(false); }}
          />
        )}
      </fieldset>

      <fieldset className="card" disabled={disabled}>
        <h2>Invoices and quotations</h2>
        <div className="grid-3 mt">
          <Field label="Next invoice number" hint="Never goes below the highest number already used.">
            <input type="number" min="1" value={form.nextInvoiceNumber} onChange={set("nextInvoiceNumber")} />
          </Field>
          <Field label="Next quotation number" hint="Shown as Q-1001, Q-1002 …">
            <input type="number" min="1" value={form.nextQuotationNumber} onChange={set("nextQuotationNumber")} />
          </Field>
          <Field label="Currency" hint="Used on the screens and in every PDF.">
            <select value={form.currencyCode} onChange={(e) => setForm({ ...form, currencyCode: e.target.value })}>
              {settings.currencies.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
          </Field>
          <Field label="PDF main colour (orange)" hint="Title, lines and the Grand Total band.">
            <input type="color" value={form.accentColor} onChange={set("accentColor")} className="color-input" />
          </Field>
          <Field label="PDF dark colour (grey)" hint="Table header and company name.">
            <input type="color" value={form.darkColor} onChange={set("darkColor")} className="color-input" />
          </Field>
          <Field label="Default note to customer" className="span-2">
            <textarea rows={3} value={form.defaultNotes} onChange={set("defaultNotes")} maxLength={1000} />
          </Field>
          <Field label="Footer line (optional)" hint="Shown at the very bottom, after your company name.">
            <input value={form.footerText} onChange={set("footerText")} maxLength={200} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="card" disabled={disabled}>
        <h2>Security</h2>
        <div className="grid-3 mt">
          <Field label="Lock the app after this many minutes without use">
            <input type="number" min="1" max="240" value={form.autoLockMinutes} onChange={set("autoLockMinutes")} />
          </Field>
        </div>
      </fieldset>

      {!can("users.manage") && (
        <section className="card">
          <h2>My password</h2>
          <p className="muted">Only an Admin can change passwords. Please ask an Admin if you need a new one.</p>
        </section>
      )}

      {can("users.manage") && <UsersSection />}

      {can("backup.manage") && (
        <section className="card">
          <h2>Backup and Restore</h2>
          <p className="muted">
            A backup is one file with all your invoices, customers, settings and user accounts. Make one regularly and keep it somewhere
            safe, for example on a USB stick or in your cloud storage.
          </p>
          <div className="row mt">
            <button className="btn btn-primary btn-lg" onClick={backup}><DatabaseBackup size={22} /> Backup database</button>
            <button className="btn btn-lg" onClick={restore}><ArchiveRestore size={22} /> Restore from backup</button>
          </div>
        </section>
      )}

      {isAdmin && (
        <div className="row end mt">
          <button className="btn" onClick={() => setForm(Object.fromEntries(EDITABLE.map((k) => [k, settings[k]])))}>
            <RotateCcw size={20} /> Undo unsaved changes
          </button>
          <button className="btn btn-primary btn-lg" onClick={save} disabled={busy}><Save size={22} /> Save settings</button>
        </div>
      )}
    </div>
  );
}
