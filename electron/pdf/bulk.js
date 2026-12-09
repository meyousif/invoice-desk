"use strict";
// Saves many invoice or quotation PDFs into one folder. A file that is already there is never
// overwritten: the new one gets " (2)", " (3)" ... added to its name.

const fs = require("fs");
const path = require("path");
const { invalid } = require("../errors");
const { pdfFileName } = require("./pdf");

const MAX_BULK = 500;

/** "a.pdf" -> "a (2).pdf" -> "a (3).pdf" ... until exists(name) is false. */
function uniqueName(name, exists) {
  if (!exists(name)) return name;
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let n = 2; ; n++) {
    const next = `${base} (${n})${ext}`;
    if (!exists(next)) return next;
  }
}

/** render(doc) returns the PDF bytes. Documents are made one at a time to keep memory low. */
async function saveManyPdfs(docs, folder, render) {
  if (!Array.isArray(docs) || docs.length === 0) throw invalid("Select at least one document first.");
  if (docs.length > MAX_BULK) throw invalid(`You can download at most ${MAX_BULK} PDFs at a time.`);
  const files = [];
  for (const doc of docs) {
    const bytes = await render(doc);
    const name = uniqueName(pdfFileName(doc), (n) => fs.existsSync(path.join(folder, n)));
    fs.writeFileSync(path.join(folder, name), bytes, { flag: "wx" });
    files.push(name);
  }
  return { folder, count: files.length, files };
}

module.exports = { saveManyPdfs, uniqueName, MAX_BULK };
