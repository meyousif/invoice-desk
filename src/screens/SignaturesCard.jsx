import { useState } from "react";
import { PenLine, X } from "lucide-react";
import { useApp } from "../components/ui.jsx";
import SignaturePad from "../components/SignaturePad.jsx";

/**
 * Signatures for this invoice. Only the company signature can be added (optional); the customer box is always
 * a blank line for signing by hand. form.companySignatureSource: "none" | "saved" (copy from Settings) | "drawn".
 */
export default function SignaturesCard({ form, change, kind = "invoice" }) {
  const { settings } = useApp();
  const [padOpen, setPadOpen] = useState(false);
  const source = form.companySignatureSource;
  const savedAvailable = !!settings.companySignature || (source === "saved" && !!form.companySignature);
  const companyPreview = source === "saved" ? form.companySignature || settings.companySignature : source === "drawn" ? form.companySignature : "";

  function chooseSaved(checked) {
    // an invoice that already holds a copy keeps it; otherwise the current saved signature is copied when saving
    change({ companySignatureSource: checked ? "saved" : "none", companySignature: "" });
  }

  function saveDrawing(picture) {
    change({ companySignatureSource: "drawn", companySignature: picture });
    setPadOpen(false);
  }

  return (
    <section className="card">
      <h2>Signatures (optional)</h2>
      <p className="muted">The company signature is optional. If you leave it empty, the PDF has a blank line to sign by hand.</p>
      <div className="grid-2 mt">
        <div className="sign-card">
          <div className="sign-title">Authorized Signature (company)</div>
          <SignaturePreview picture={companyPreview} />
          <label className={"check" + (savedAvailable ? "" : " is-disabled")}>
            <input type="checkbox" checked={source === "saved"} disabled={!savedAvailable} onChange={(e) => chooseSaved(e.target.checked)} />
            Add saved company signature
          </label>
          {!savedAvailable && <span className="field-hint">No company signature saved yet. An administrator can add one in Settings.</span>}
          <div className="row">
            <button className="btn" onClick={() => setPadOpen(true)}><PenLine size={20} /> Sign now</button>
            {source !== "none" && (
              <button className="btn btn-danger" onClick={() => change({ companySignatureSource: "none", companySignature: "" })}>
                <X size={20} /> Remove
              </button>
            )}
          </div>
        </div>

        {kind === "invoice" ? (
          <div className="sign-card">
            <div className="sign-title">Customer Signature</div>
            <SignaturePreview picture="" />
            <p className="muted">The customer signs the printed copy by hand. The PDF has a blank signature line with blank Name and Date lines.</p>
          </div>
        ) : (
          <p className="muted">A quotation has no customer signature.</p>
        )}
      </div>

      {padOpen && <SignaturePad title={`Company signature for this ${kind}`} onSave={saveDrawing} onClose={() => setPadOpen(false)} />}
    </section>
  );
}

function SignaturePreview({ picture }) {
  return (
    <div className="sign-preview">
      {picture ? <img src={picture} alt="Signature" /> : <span className="muted">Blank line (sign by hand)</span>}
    </div>
  );
}
