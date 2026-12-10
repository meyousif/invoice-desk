"use strict";
// Branding and installer settings: MI Paver Blocks logo and icon, and an installer that keeps the data.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Database } = require("../electron/db/database");
const { createServices } = require("../electron/services");
const { renderDocumentHtml } = require("../electron/pdf/invoiceTemplate");
const { APP_ICON } = require("../electron/paths");

const ROOT = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "invoicedesk-brand-"));
  const db = await Database.open(path.join(dir, "test.sqlite"));
  const s = createServices(db, { dataDir: dir, now: () => Date.parse("2026-12-10T10:00:00Z") });
  await s.auth.setupAdmin({ username: "admin", displayName: "Test Admin", password: "correct horse 1" });
  return { s };
}

/** Sizes stored in a .ico file. */
function icoSizes(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.readUInt16LE(2), 1, "it is an icon file");
  return Array.from({ length: b.readUInt16LE(4) }, (_, n) => b.readUInt8(6 + n * 16) || 256);
}

test("a new install is branded MI Paver Blocks with the real logo, no dummy name or YOUR LOGO picture", async () => {
  const { s } = await setup();
  const all = s.settings.getAll();
  assert.equal(all.companyName, "MI Paver Blocks");
  assert.match(all.logo, /^data:image\/jpeg;base64,/);
  assert.ok(all.logo.length < 1_500_000, "small enough for the Settings logo rule");
  const html = renderDocumentHtml(s.invoices.save(1, { date: "2026-12-10", bill: { name: "Jane Tester" }, items: [{ description: "Pavers", qty: "1", price: "100" }] }), all);
  assert.match(html, /class="company-name">MI Paver Blocks</);
  assert.ok(!html.includes("Your Company Name"));
  assert.ok(html.includes(`<img src="${all.logo}"`), "the logo is at the top of the PDF");
});

test("PDF logo keeps its shape: limited by width and height, never stretched", async () => {
  const { s } = await setup();
  const html = renderDocumentHtml(s.quotations.save(1, { date: "2026-12-10", bill: { name: "Jane Tester" }, items: [{ description: "Pavers", qty: "1", price: "100" }] }), s.settings.getAll());
  const rule = /\.brand img \{([^}]*)\}/.exec(html)[1];
  assert.match(rule, /max-width:/);
  assert.match(rule, /max-height:/);
  assert.match(rule, /object-fit: contain/);
  assert.ok(!/(^|[^-])width:|(^|[^-])height:/.test(rule.replace(/max-(width|height):/g, "")), "no fixed width or height that could stretch it");
});

test("a logo and company name already saved in Settings are kept", async () => {
  const { s } = await setup();
  const mine = "data:image/png;base64,iVBORw0KGgo=";
  s.settings.update(1, { companyName: "My Own Name", logo: mine });
  assert.equal(s.settings.getAll().companyName, "My Own Name");
  assert.equal(s.settings.getAll().logo, mine);
});

test("icon: build/icon.ico has 16, 24, 32, 48, 64, 128 and 256 px, and the window uses it", () => {
  assert.deepEqual(icoSizes(path.join(ROOT, "build", "icon.ico")), [16, 24, 32, 48, 64, 128, 256]);
  assert.equal(path.resolve(APP_ICON), path.join(ROOT, "build", "icon.ico"));
  assert.ok(pkg.build.files.includes("build/icon.ico"), "the icon is packed into the app for the window and taskbar");
  for (const f of ["src/assets/mi-mark.png", "src/assets/logo.jpg", "electron/assets/default-logo.jpg"]) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
});

test("installer: Invoice Desk by MI Paver Blocks 1.0.0, choose folder, shortcuts, uninstaller, data kept", () => {
  assert.equal(pkg.productName, "Invoice Desk", "the data folder %APPDATA%\Invoice Desk comes from this name; it must not change");
  assert.equal(pkg.version, "1.0.0");
  assert.equal(pkg.author, "MI Paver Blocks");
  assert.match(pkg.build.copyright, /MI Paver Blocks/);
  assert.equal(pkg.build.appId, "com.yourcompany.invoicedesk", "same id as before, so a new installer updates the old one");
  assert.equal(pkg.build.win.icon, "build/icon.ico");
  assert.deepEqual(pkg.build.win.target, ["nsis"]);
  const n = pkg.build.nsis;
  assert.equal(n.oneClick, false);
  assert.equal(n.allowToChangeInstallationDirectory, true);
  assert.equal(n.createDesktopShortcut, "always");
  assert.equal(n.createStartMenuShortcut, true);
  assert.equal(n.deleteAppDataOnUninstall, false, "uninstall and update never delete %APPDATA%\Invoice Desk");
  for (const k of ["installerIcon", "uninstallerIcon", "installerHeaderIcon"]) assert.equal(n[k], "build/icon.ico", k);
  assert.equal(n.uninstallDisplayName, "Invoice Desk");
  assert.ok(!pkg.build.files.some((f) => /sqlite|safety|backup/i.test(f)), "no data files are packed");
});
