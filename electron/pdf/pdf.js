"use strict";
// Turns the invoice or quotation page into a real A4 PDF with Chromium's printer (sharp, selectable text).

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { BrowserWindow } = require("electron");
const { renderDocumentHtml, footerHtml } = require("./invoiceTemplate");

async function documentToPdf(doc, settings) {
  const html = renderDocumentHtml(doc, settings);
  const tmp = path.join(os.tmpdir(), `invoice-desk-${crypto.randomBytes(8).toString("hex")}.html`);
  fs.writeFileSync(tmp, html, "utf8");
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await win.loadFile(tmp);
    return await win.webContents.printToPDF({
      pageSize: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: footerHtml(settings),
    });
  } finally {
    win.destroy();
    fs.rm(tmp, { force: true }, () => {});
  }
}

/** "Invoice 1001 - Acme Co.pdf" / "Quotation Q-1001 - Acme Co.pdf", without characters Windows does not allow. */
function pdfFileName(doc) {
  const who = (doc.bill.company || doc.bill.name || "").replace(/[\\/:*?"<>|\r\n\t]/g, "").trim().slice(0, 60);
  const name = doc.kind === "quotation" ? `Quotation ${doc.label}` : `Invoice ${doc.number}`;
  return `${name}${who ? " - " + who : ""}.pdf`;
}

module.exports = { documentToPdf, pdfFileName };
