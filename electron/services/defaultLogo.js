"use strict";
// The MI Paver Blocks logo used on the PDF until another logo is chosen in Settings.

const fs = require("fs");
const path = require("path");

const DEFAULT_LOGO = "data:image/jpeg;base64," + fs.readFileSync(path.join(__dirname, "..", "assets", "default-logo.jpg")).toString("base64");

module.exports = { DEFAULT_LOGO };
