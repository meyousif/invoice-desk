// Filters for the Past Invoices / Past Quotations lists (also used by "Select all shown").
// status: "" (all), an invoice payment status (unpaid, partial, paid), a quotation status, or "cancelled".
// from / to: ISO dates (YYYY-MM-DD), both included.

function statusOf(doc, kind) {
  if (doc.status === "cancelled") return "cancelled";
  return kind === "invoice" ? doc.paymentStatus : doc.status;
}

export function filterDocuments(list, kind, { status = "", from = "", to = "" } = {}) {
  return list.filter(
    (d) => (!status || statusOf(d, kind) === status) && (!from || d.date >= from) && (!to || d.date <= to)
  );
}
