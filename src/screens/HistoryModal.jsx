import { useEffect, useState } from "react";
import { call } from "../lib/api";
import { Modal } from "../components/ui.jsx";
import HistoryList from "../components/HistoryList.jsx";

/** "History" button on an invoice or quotation: every change to it, oldest first. Read only. */
export default function HistoryModal({ kind, id, title, onClose }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    call(kind === "quotation" ? "quotations:history" : "invoices:history", id).then(setEntries, (err) => setError(err.message));
  }, [kind, id]);
  return (
    <Modal title={`History of ${title}`} onClose={onClose} wide footer={<button className="btn" onClick={onClose}>Close</button>}>
      <p className="muted">This record cannot be changed or deleted.</p>
      {error ? <p className="form-error">{error}</p> : entries === null ? <p className="muted">Loading…</p> : <HistoryList entries={entries} />}
    </Modal>
  );
}
