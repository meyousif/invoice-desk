// Display helpers. The main process recalculates every total when saving; these are for the screen only.

/** 1250000 -> "Rs. 12,500"; paisa only when there are some: "Rs. 12,500.50". Same rule as the PDF. */
export function money(cents, symbol = "Rs. ") {
  const abs = Math.abs(cents);
  const digits = abs % 100 === 0 ? 0 : 2;
  return (cents < 0 ? "-" : "") + symbol + (abs / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function toCents(price) {
  const n = parseFloat(String(price ?? "").replace(/[$,\s]/g, ""));
  return isFinite(n) ? Math.round(n * 100) : 0;
}

export function toQty(qty) {
  const n = parseFloat(String(qty ?? "").replace(/[,\s]/g, ""));
  return isFinite(n) ? n : 0;
}

/**
 * Live preview of one line, same rule as the main process (which checks it again when saving):
 * gross = qty x price, discount = % of gross or a fixed amount, total = gross - discount.
 */
export function lineAmounts(item) {
  const grossCents = Math.round(toQty(item.qty) * toCents(item.price));
  const discountCents =
    item.discountType === "percent" ? Math.round((grossCents * Math.min(toQty(item.discount), 100)) / 100) : toCents(item.discount);
  return { grossCents, discountCents, totalCents: grossCents - discountCents, tooBig: discountCents > grossCents };
}

export function usDate(iso) {
  const [y, m, d] = String(iso || "").split("-");
  return y && m && d ? `${m}/${d}/${y}` : "";
}

export function todayIso() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

export const customerLabel = (c) => (c.name && c.company ? `${c.name} — ${c.company}` : c.name || c.company || "");

export const PAYMENT_METHODS = { cash: "Cash", bank: "Bank transfer", cheque: "Cheque" };

/** Status words and chip colours used in lists and on the editor. */
export const PAYMENT_STATUS = {
  unpaid: { label: "Unpaid", cls: "chip-off" },
  partial: { label: "Partially Paid", cls: "chip-warn" },
  paid: { label: "Paid", cls: "chip-ok" },
};
export const QUOTE_STATUS = {
  open: { label: "Open", cls: "chip-info" },
  converted: { label: "Converted", cls: "chip-ok" },
  cancelled: { label: "Cancelled", cls: "chip-cancel" },
};
export const CANCELLED = { label: "Cancelled", cls: "chip-cancel" };


export function dateTime(isoStamp) {
  const t = new Date(isoStamp);
  if (isNaN(t)) return "";
  return t.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
