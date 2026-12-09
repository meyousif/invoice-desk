"use strict";
// A neutral "YOUR LOGO" picture used until the real logo is chosen in Settings.

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="100" viewBox="0 0 320 100">
<rect x="2" y="2" width="316" height="96" rx="14" fill="#f4f6fa" stroke="#9aa4b2" stroke-width="3" stroke-dasharray="10 7"/>
<circle cx="56" cy="50" r="26" fill="#c62828"/>
<path d="M44 50h24M56 38v24" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
<text x="100" y="47" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" fill="#1f2937">YOUR LOGO</text>
<text x="100" y="72" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#6b7280">Change it in Settings</text>
</svg>`;

const PLACEHOLDER_LOGO = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");

module.exports = { PLACEHOLDER_LOGO };
