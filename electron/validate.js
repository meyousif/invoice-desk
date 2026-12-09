"use strict";
// Input checks shared by all services. Every value coming from the window is checked here.

const { invalid } = require("./errors");

function text(value, label, { max = 200, required = false } = {}) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string" && typeof value !== "number") throw invalid(`${label} is not valid.`);
  const s = String(value).trim();
  if (required && !s) throw invalid(`Please enter ${label.toLowerCase()}.`);
  if (s.length > max) throw invalid(`${label} is too long (max ${max} characters).`);
  return s;
}

function id(value, label = "Record") {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw invalid(`${label} is not valid.`);
  return n;
}

function intInRange(value, label, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw invalid(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

/** "1,234.5" or 1234.5 -> 123450 cents */
function moneyToCents(value, label) {
  const s = String(value ?? "").replace(/[$,\s]/g, "");
  if (s === "") return 0;
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(s)) throw invalid(`${label} must be a number like 12.50`);
  return Math.round(parseFloat(s) * 100);
}

function quantity(value, label) {
  const s = String(value ?? "").replace(/[,\s]/g, "");
  if (s === "") return 0;
  if (!/^\d{1,7}(\.\d{0,3})?$/.test(s)) throw invalid(`${label} must be a number like 12 or 12.5`);
  return parseFloat(s);
}

function isoDate(value, label) {
  const s = String(value ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw invalid(`${label} is not a valid date.`);
  return s;
}

const SIGNATURE_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const MAX_SIGNATURE_CHARS = 500_000; // about 350 KB picture

/** A signature picture (PNG/JPG as a data URL), or "" for none. */
function signatureImage(value, label) {
  const s = String(value ?? "");
  if (s === "") return "";
  if (s.length > MAX_SIGNATURE_CHARS || !SIGNATURE_RE.test(s)) throw invalid(`${label} must be a PNG or JPG picture (max about 350 KB).`);
  return s;
}

function plainObject(value, label = "Data") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid(`${label} is not valid.`);
  return value;
}

module.exports = { text, id, intInRange, moneyToCents, quantity, isoDate, plainObject, signatureImage };
