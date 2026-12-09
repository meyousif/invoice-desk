import { useState } from "react";
import { call } from "../lib/api";
import { Field } from "../components/ui.jsx";
import AuthLayout from "./AuthLayout.jsx";

export default function Setup({ onDone }) {
  const [form, setForm] = useState({ displayName: "", username: "", password: "", password2: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.password !== form.password2) return setError("The two passwords are not the same.");
    setBusy(true);
    try {
      onDone(await call("auth:setup", { displayName: form.displayName, username: form.username, password: form.password }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Welcome to Invoice Desk" subtitle="First, create the administrator account. You will use it to sign in.">
      <form onSubmit={submit} className="stack">
        <Field label="Your name">
          <input value={form.displayName} onChange={set("displayName")} autoFocus required maxLength={80} />
        </Field>
        <Field label="Username" hint="Letters and numbers, no spaces. Example: admin">
          <input value={form.username} onChange={set("username")} required autoComplete="username" maxLength={32} />
        </Field>
        <Field label="Password" hint="At least 8 characters. Write it down somewhere safe.">
          <input type="password" value={form.password} onChange={set("password")} required autoComplete="new-password" />
        </Field>
        <Field label="Type the password again">
          <input type="password" value={form.password2} onChange={set("password2")} required autoComplete="new-password" />
        </Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? "Creating…" : "Create account and start"}
        </button>
      </form>
    </AuthLayout>
  );
}
