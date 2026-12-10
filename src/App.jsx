import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock, LogOut } from "lucide-react";
import { call, onSessionProblem } from "./lib/api";
import { useIdleLock } from "./lib/useIdleLock";
import { AppContext, useConfirmDialog, useToast } from "./components/ui.jsx";
import Setup from "./screens/Setup.jsx";
import Login from "./screens/Login.jsx";
import LockScreen from "./screens/LockScreen.jsx";
import Dashboard from "./screens/Dashboard.jsx";
import DocumentEditor from "./screens/DocumentEditor.jsx";
import PastInvoices from "./screens/PastInvoices.jsx";
import PastQuotations from "./screens/PastQuotations.jsx";
import ActivityLog from "./screens/ActivityLog.jsx";
import Customers from "./screens/Customers.jsx";
import Settings from "./screens/Settings.jsx";
import markUrl from "./assets/mi-mark.png";

export default function App() {
  const [status, setStatus] = useState(null); // { needsSetup, user, locked }
  const [settings, setSettings] = useState(null);
  const [view, setView] = useState({ name: "dashboard" });
  const toast = useToast();
  const { confirm, dialog } = useConfirmDialog();

  const refreshStatus = useCallback(async () => setStatus(await call("auth:status")), []);
  const reloadSettings = useCallback(async () => setSettings(await call("settings:get")), []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  // load settings once signed in
  const user = status?.user;
  useEffect(() => {
    if (user && !status.locked) reloadSettings().catch(() => {});
  }, [user?.id, status?.locked, reloadSettings]);

  // if the main process says the session is locked or gone, show the right screen
  useEffect(
    () =>
      onSessionProblem((code) =>
        setStatus((s) => (code === "LOCKED" ? { ...s, locked: true } : { ...s, user: null, locked: false }))
      ),
    []
  );

  const lock = useCallback(async () => setStatus(await call("auth:lock")), []);
  useIdleLock(!!user && !status?.locked, settings?.autoLockMinutes || 10, lock);

  const signedIn = useCallback((st) => {
    setStatus(st);
    setView({ name: "dashboard" });
  }, []);

  const logout = async () => {
    setStatus(await call("auth:logout"));
    setSettings(null);
  };

  const ctx = useMemo(
    () => ({
      user,
      settings,
      reloadSettings,
      setSettings,
      go: (name, params = {}) => setView({ name, ...params }),
      toast: toast.show,
      confirm,
      afterRestore: () => {
        setSettings(null);
        setStatus({ needsSetup: false, user: null, locked: false });
      },
      can: (perm) => !!user?.permissions?.includes(perm),
    }),
    [user, settings, reloadSettings, toast.show, confirm]
  );

  if (!status) return <div className="center-screen muted">Loading…</div>;
  if (status.needsSetup) return <Setup onDone={signedIn} />;
  if (!user) return <Login onDone={signedIn} />;

  return (
    <AppContext.Provider value={ctx}>
      {status.locked && <LockScreen user={user} onUnlocked={setStatus} onSignOut={logout} />}
      <div className="app-shell" hidden={status.locked} aria-hidden={status.locked}>
        <header className="topbar">
          <button className="brand" onClick={() => setView({ name: "dashboard" })} title="Go to the home screen">
            <img className="brand-mark" src={markUrl} alt="MI Paver Blocks" width="256" height="256" />
            <span>
              <strong>Invoice Desk</strong>
              <small>{settings?.companyName || ""}</small>
            </span>
          </button>
          <div className="row">
            <span className="muted signed-in">
              Signed in as <strong>{user.displayName}</strong> ({user.role === "admin" ? "Admin" : "Staff"})
            </span>
            <button className="btn btn-ghost" onClick={lock} title="Lock the screen now">
              <Lock size={20} /> Lock
            </button>
            <button className="btn btn-ghost" onClick={logout}>
              <LogOut size={20} /> Sign out
            </button>
          </div>
        </header>
        <main className="content">{settings ? <Screen view={view} /> : <p className="muted">Loading…</p>}</main>
      </div>
      {dialog}
      {toast.view}
    </AppContext.Provider>
  );
}

function Screen({ view }) {
  switch (view.name) {
    case "invoice":
      return <DocumentEditor key={JSON.stringify(view)} kind="invoice" mode={view} />;
    case "quotation":
      return <DocumentEditor key={JSON.stringify(view)} kind="quotation" mode={view} />;
    case "history":
      return <PastInvoices />;
    case "quotes":
      return <PastQuotations />;
    case "activity":
      return <ActivityLog />;
    case "customers":
      return <Customers />;
    case "settings":
      return <Settings />;
    default:
      return <Dashboard />;
  }
}
