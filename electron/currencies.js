"use strict";
// Currencies the app can show. The symbol is written in front of every amount.

const CURRENCIES = {
  PKR: { label: "Pakistani Rupee (Rs.)", symbol: "Rs. " },
  USD: { label: "US Dollar ($)", symbol: "$" },
  AED: { label: "UAE Dirham (AED)", symbol: "AED " },
  SAR: { label: "Saudi Riyal (SAR)", symbol: "SAR " },
  GBP: { label: "British Pound (£)", symbol: "£" },
  EUR: { label: "Euro (€)", symbol: "€" },
};

const DEFAULT_CURRENCY = "PKR";

const currencySymbol = (code) => (CURRENCIES[code] || CURRENCIES[DEFAULT_CURRENCY]).symbol;
const currencyList = () => Object.entries(CURRENCIES).map(([code, c]) => ({ code, label: c.label }));

module.exports = { CURRENCIES, DEFAULT_CURRENCY, currencySymbol, currencyList };
