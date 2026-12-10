"use strict";
// App start-up: opens the database, registers the commands and shows the window.

const path = require("path");
const { app, BrowserWindow, ipcMain, session, dialog } = require("electron");
const { Database } = require("./db/database");
const { createServices } = require("./services");
const { registerIpc } = require("./ipc");
const { APP_ICON, APP_ID } = require("./paths");

let mainWindow = null;

// Developers/tests may point the app at a separate data folder; the installed app never does.
const dataDir = () => (!app.isPackaged && process.env.INVOICEDESK_DATA_DIR) || app.getPath("userData");

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: "Invoice Desk",
    icon: APP_ICON,
    backgroundColor: "#f3f5f9",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });
  mainWindow.removeMenu();
  mainWindow.once("ready-to-show", () => mainWindow.show());

  // the window may never open other pages or pop-ups
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (e) => e.preventDefault());

  mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  mainWindow.on("closed", () => (mainWindow = null));
  return mainWindow;
}

// A developer/test data folder also gets its own browser profile, so a test copy can run next to the real app.
if (!app.isPackaged && process.env.INVOICEDESK_DATA_DIR) app.setPath("userData", process.env.INVOICEDESK_DATA_DIR);

app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
    try {
      const db = await Database.open(path.join(dataDir(), "invoice-desk.sqlite"));
      const services = createServices(db, { dataDir: dataDir() });
      registerIpc(ipcMain, services, () => mainWindow);
      const win = createWindow();
      if (!app.isPackaged && process.env.INVOICEDESK_SMOKE_DIR) require("../tests/smoke/runSmoke").run(win, services);
    } catch (err) {
      console.error(err);
      dialog.showErrorBox("Invoice Desk could not start", String(err && err.message));
      app.quit();
    }
  });

  app.on("window-all-closed", () => app.quit());
}
