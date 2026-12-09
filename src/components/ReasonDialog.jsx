import { useState } from "react";
import { Modal, Field } from "./ui.jsx";

/** Asks for a written reason before cancelling something (it is kept in the history). */
export default function ReasonDialog({ title, message, confirmLabel, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setError("");
    setBusy(true);
    try {
      await onConfirm(reason);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Keep it</button>
          <button className="btn btn-danger-solid" onClick={submit} disabled={busy}>{confirmLabel}</button>
        </>
      }
    >
      <p className="confirm-text">{message}</p>
      <Field label="Reason (required)">
        <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </Field>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
