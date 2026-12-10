"use strict";
// Files the main process needs, in one place (also checked by the tests).

const path = require("path");

/** MI Paver Blocks icon for the window and the taskbar (packed into the app, see package.json "files"). */
const APP_ICON = path.join(__dirname, "..", "build", "icon.ico");

/** Same id as the installer's appId, so Windows groups the taskbar button with the shortcuts. */
const APP_ID = "com.yourcompany.invoicedesk";

module.exports = { APP_ICON, APP_ID };
