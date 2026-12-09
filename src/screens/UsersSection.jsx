import { useCallback, useEffect, useState } from "react";
import { UserPlus, KeyRound, UserX, UserCheck } from "lucide-react";
import { call } from "../lib/api";
import { useApp, Field, Modal } from "../components/ui.jsx";

const ROLE_LABELS = { admin: "Admin", staff: "Staff" };

/** Administrators add people, turn accounts off and on, and set new passwords. */
export default function UsersSection() {
  const { user, toast, confirm } = useApp();
  const [users, setUsers] = useState([]);
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState(null);

  const load = useCallback(() => {
    call("users:list").then(setUsers).catch((err) => toast(err.message, { error: true }));
  }, [toast]);
  useEffect(load, [load]);

  async function toggle(u) {
    const ok = await confirm({
      title: u.active ? "Turn off account" : "Turn on account",
      message: u.active ? `${u.displayName} will no longer be able to sign in.` : `${u.displayName} will be able to sign in again.`,
      confirmLabel: u.active ? "Turn off" : "Turn on",
      danger: u.active,
    });
    if (!ok) return;
    try {
      await call("users:setActive", u.id, !u.active);
      load();
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Users</h2>
          <p className="muted">
            Staff can create and view invoices, quotations and customers, and record payments. Only an Admin can change or cancel saved
            records, change settings, passwords and users, and see the Activity Log.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><UserPlus size={20} /> Add user</button>
      </div>
      <table className="table">
        <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td><strong>{u.displayName}</strong>{u.id === user.id && <span className="muted"> (you)</span>}</td>
              <td>{u.username}</td>
              <td>{ROLE_LABELS[u.role] || u.role}</td>
              <td>
                <span className={"chip " + (u.active ? "chip-ok" : "chip-off")}>{u.active ? "Active" : "Turned off"}</span>
                {u.lockedUntil && <div className="bad-text">Locked (wrong passwords)</div>}
              </td>
              <td className="actions">
                <button className="btn btn-sm" onClick={() => setResetFor(u)}><KeyRound size={18} /> {u.id === user.id ? "Change my password" : "New password"}</button>
                {u.id !== user.id && (
                  <button className={"btn btn-sm" + (u.active ? " btn-danger" : "")} onClick={() => toggle(u)}>
                    {u.active ? <><UserX size={18} /> Turn off</> : <><UserCheck size={18} /> Turn on</>}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {adding && <AddUser onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast("User added"); load(); }} />}
      {resetFor && <ResetPassword target={resetFor} onClose={() => setResetFor(null)} onSaved={() => { setResetFor(null); toast("Password changed"); }} />}
    </section>
  );
}

function AddUser({ onClose, onSaved }) {
  const [form, setForm] = useState({ displayName: "", username: "", password: "", role: "staff" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function save() {
    setError("");
    try {
      await call("users:create", form);
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <Modal title="Add user" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Add user</button></>}>
      <div className="grid-2">
        <Field label="Name"><input value={form.displayName} onChange={set("displayName")} maxLength={80} /></Field>
        <Field label="Username" hint="No spaces"><input value={form.username} onChange={set("username")} maxLength={32} autoComplete="off" /></Field>
        <Field label="Password" hint="At least 8 characters"><input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" /></Field>
        <Field label="Role">
          <select value={form.role} onChange={set("role")}>
            <option value="staff">Staff</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}

function ResetPassword({ target, onClose, onSaved }) {
  const { user } = useApp();
  const [form, setForm] = useState({ adminPassword: "", newPassword: "", newPassword2: "" });
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const self = target.id === user.id;
  async function save() {
    setError("");
    if (form.newPassword !== form.newPassword2) return setError("The two new passwords are not the same.");
    try {
      await call("users:changePassword", { userId: target.id, adminPassword: form.adminPassword, newPassword: form.newPassword });
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <Modal title={self ? "Change my password" : `New password for ${target.displayName}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Change password</button></>}>
      <div className="grid-2">
        <Field label="Your current Admin password" hint="Needed for every password change. 5 wrong tries lock your account for 5 minutes." className="span-2">
          <input type="password" value={form.adminPassword} onChange={set("adminPassword")} autoComplete="current-password" />
        </Field>
        <Field label="New password" hint={self ? "At least 8 characters." : "At least 8 characters. Tell the person in person, not by email."}>
          <input type="password" value={form.newPassword} onChange={set("newPassword")} autoComplete="new-password" />
        </Field>
        <Field label="New password again">
          <input type="password" value={form.newPassword2} onChange={set("newPassword2")} autoComplete="new-password" />
        </Field>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
