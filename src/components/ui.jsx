import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

/* ---------- app-wide context: who is signed in, settings, navigation, toasts, confirm ---------- */
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

/* ---------- labelled input ---------- */
export function Field({ label, hint, children, className = "" }) {
  return (
    <label className={"field " + className}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/* ---------- modal window ---------- */
export function Modal({ title, children, footer, onClose, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector("input, textarea, select, button.btn-primary");
    first?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={"modal" + (wide ? " modal-wide" : "")} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={22} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- "Are you sure?" ---------- */
export function useConfirmDialog() {
  const [state, setState] = useState(null);
  const confirm = useCallback(
    (opts) => new Promise((resolve) => setState({ ...opts, resolve })),
    []
  );
  const close = (answer) => {
    state?.resolve(answer);
    setState(null);
  };
  const dialog = state && (
    <Modal
      title={state.title || "Please confirm"}
      onClose={() => close(false)}
      footer={
        <>
          <button className="btn" onClick={() => close(false)}>
            {state.cancelLabel || "Cancel"}
          </button>
          <button className={"btn " + (state.danger ? "btn-danger-solid" : "btn-primary")} onClick={() => close(true)}>
            {state.confirmLabel || "OK"}
          </button>
        </>
      }
    >
      <p className="confirm-text">{state.message}</p>
    </Modal>
  );
  return { confirm, dialog };
}

/* ---------- small message at the bottom of the screen ---------- */
export function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((message, opts = {}) => {
    clearTimeout(timer.current);
    setToast({ message, ...opts });
    timer.current = setTimeout(() => setToast(null), opts.action ? 9000 : 4000);
  }, []);
  const view = toast && (
    <div className={"toast" + (toast.error ? " toast-error" : "")} role="status">
      <span>{toast.message}</span>
      {toast.action && (
        <button
          className="btn btn-sm btn-light"
          onClick={() => {
            toast.action.onClick();
            setToast(null);
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button className="icon-btn icon-btn-light" onClick={() => setToast(null)} aria-label="Close message">
        <X size={18} />
      </button>
    </div>
  );
  return { show, view };
}

/* ---------- page header with back button ---------- */
export function PageHeader({ title, subtitle, onBack, actions }) {
  return (
    <div className="page-header">
      <div className="page-header-left">
        {onBack && (
          <button className="btn btn-ghost" onClick={onBack}>
            ← Back
          </button>
        )}
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, children }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}
