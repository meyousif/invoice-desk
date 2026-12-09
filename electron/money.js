"use strict";
// One money format for the whole app: 1250000 -> "Rs. 12,500"; paisa only when there are some: "Rs. 12,500.50".

function money(cents, symbol) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const digits = abs % 100 === 0 ? 0 : 2;
  return sign + symbol + (abs / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

module.exports = { money };
