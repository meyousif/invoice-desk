import { call } from "../lib/api";

/** Asks where to save, writes the PDF, then offers to open it. kind: "invoice" | "quotation" */
export async function downloadPdf(kind, id, toast) {
  try {
    const result = await call("pdf:download", kind, id);
    if (!result) return false; // the person pressed Cancel in the save window
    toast("PDF saved: " + result.path, {
      action: { label: "Open PDF", onClick: () => call("pdf:openLast").catch(() => {}) },
    });
    return true;
  } catch (err) {
    toast(err.message, { error: true });
    return false;
  }
}
