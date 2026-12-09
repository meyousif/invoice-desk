import { actionLabel } from "../lib/auditLabels";
import { dateTime } from "../lib/format";

/** History entries: when, who, what, and a small old → new table for changed fields. */
export default function HistoryList({ entries, showRecord = false }) {
  if (!entries.length) return <p className="muted pad">Nothing recorded yet.</p>;
  return (
    <ol className="history">
      {entries.map((e) => (
        <li key={e.id} className="history-item">
          <div className="history-head">
            <strong>{actionLabel(e.action)}</strong>
            {showRecord && e.details && <span className="chip">{e.details}</span>}
            <span className="muted">
              {dateTime(e.at)} · {e.userName || "Unknown user"}
            </span>
          </div>
          {!showRecord && e.details && !e.changes.length && <div className="muted">{e.details}</div>}
          {e.changes.length > 0 && (
            <table className="changes">
              <thead>
                <tr><th>Field</th><th>Old value</th><th>New value</th></tr>
              </thead>
              <tbody>
                {e.changes.map((c, i) => (
                  <tr key={i}>
                    <td>{c.field}</td>
                    <td className="pre old">{c.from || <span className="muted">(empty)</span>}</td>
                    <td className="pre new">{c.to || <span className="muted">(empty)</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </li>
      ))}
    </ol>
  );
}
