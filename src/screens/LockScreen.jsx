import { useState } from "react";
import { call } from "../lib/api";
import { Field } from "../components/ui.jsx";
import AuthLayout from "./AuthLayout.jsx";

/** Covers the app after inactivity; what you were typing stays as it was underneath. */
export default function LockScreen({ user, onUnlocked, onSignOut }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      onUnlocked(await call("auth:unlock", password));
    } catch (err) {
      setError(err.message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout overlay title="Locked" subtitle={`Enter the password for ${user.displayName} (${user.username}) to continue.`}>
      <form onSubmit={submit} className="stack">
        <Field label="Password">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required autoComplete="current-password" />
        </Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? "Checking…" : "Unlock"}
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onSignOut}>
          Sign out instead
        </button>
      </form>
    </AuthLayout>
  );
}
