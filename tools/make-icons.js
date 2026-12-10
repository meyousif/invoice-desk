"use strict";
// Developer tool (not part of the app): makes the app icons from build/logo.png.
//   npx electron tools/make-icons.js
// Writes build/mi-mark.png (the "MI" letters on a transparent background, square, for the app screens),
// src/assets/ (header mark, sign-in logo), electron/assets/default-logo.jpg (PDF logo for a new install),
// build/icon.png (256 px) and build/icon.ico (16, 24, 32, 48, 64, 128, 256 px): MI on a white rounded square.

const fs = require("fs");
const path = require("path");
const { app, nativeImage } = require("electron");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "build", "logo.png");
const CROP = { x: 170, y: 270, width: 668, height: 430 }; // the "MI" letters in the 1536 x 1024 logo
const SIZES = [16, 24, 32, 48, 64, 128, 256];

const smooth = (lo, hi, v) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));

/** Keeps the grey and orange letter faces, drops the black background and the soft orange glow. */
function cutOutLetters(img) {
  const { width, height } = img.getSize();
  const bmp = Buffer.from(img.toBitmap()); // BGRA
  for (let i = 0; i < bmp.length; i += 4) {
    const b = bmp[i], g = bmp[i + 1], r = bmp[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const grey = max - min < 30 ? smooth(14, 30, max) : 0;
    const orange = r - b > 100 ? smooth(170, 225, r) : 0;
    const a = Math.max(grey, orange);
    bmp[i + 3] = Math.round(a * 255);
    // premultiplied alpha, as nativeImage expects
    bmp[i] = Math.round(b * a); bmp[i + 1] = Math.round(g * a); bmp[i + 2] = Math.round(r * a);
  }
  keepBigShapes(bmp, width, height);
  return nativeImage.createFromBitmap(bmp, { width, height });
}

/** Removes small loose bits (the end of the swoosh, a corner of the paving): keeps shapes over 1.5% of the area. */
function keepBigShapes(bmp, width, height) {
  const label = new Int32Array(width * height).fill(-1);
  const solid = (p) => bmp[p * 4 + 3] > 40;
  const sizes = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== -1 || !solid(start)) continue;
    const id = sizes.length;
    const stack = [start];
    label[start] = id;
    let count = 0;
    while (stack.length) {
      const p = stack.pop();
      count++;
      const x = p % width, y = (p - x) / width;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const q = ny * width + nx;
        if (label[q] === -1 && solid(q)) { label[q] = id; stack.push(q); }
      }
    }
    sizes.push(count);
  }
  const min = width * height * 0.015;
  for (let p = 0; p < label.length; p++) {
    if (label[p] === -1 ? bmp[p * 4 + 3] > 0 : sizes[label[p]] < min) bmp.fill(0, p * 4, p * 4 + 4);
  }
}

/** Centres the letters on a transparent square with a little margin. */
function toSquare(img, side, fill = 0.9) {
  const { width, height } = img.getSize();
  const inner = Math.round(side * fill);
  const scale = inner / Math.max(width, height);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const small = img.resize({ width: w, height: h, quality: "best" }).toBitmap();
  const out = Buffer.alloc(side * side * 4);
  const ox = Math.floor((side - w) / 2), oy = Math.floor((side - h) / 2);
  for (let y = 0; y < h; y++) small.copy(out, ((oy + y) * side + ox) * 4, y * w * 4, (y + 1) * w * 4);
  return nativeImage.createFromBitmap(out, { width: side, height: side });
}

/** Puts the letters on a white rounded square, so the icon stays clear on dark and light taskbars. */
function onWhiteTile(img) {
  const side = img.getSize().width;
  const bmp = Buffer.from(img.toBitmap());
  const r = side * 0.2;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const dx = Math.max(r - x - 0.5, x + 0.5 - (side - r), 0), dy = Math.max(r - y - 0.5, y + 0.5 - (side - r), 0);
      const tile = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5)); // soft rounded corner
      const i = (y * side + x) * 4, a = bmp[i + 3] / 255;
      for (let c = 0; c < 3; c++) bmp[i + c] = Math.round((bmp[i + c] + 255 * (1 - a)) * tile);
      bmp[i + 3] = Math.round(255 * tile);
    }
  }
  return nativeImage.createFromBitmap(bmp, { width: side, height: side });
}

/** A .ico file holding one PNG picture per size (supported by Windows Vista and later). */
function writeIco(file, pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, n) => {
    const e = 6 + n * 16;
    header.writeUInt8(size >= 256 ? 0 : size, e); header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  fs.writeFileSync(file, Buffer.concat([header, ...pngs.map((p) => p.data)]));
}

app.whenReady().then(() => {
  const letters = cutOutLetters(nativeImage.createFromPath(SRC).crop(CROP));
  const big = onWhiteTile(toSquare(letters, 1024, 0.84));
  fs.writeFileSync(path.join(ROOT, "build", "mi-mark.png"), toSquare(letters, 512).toPNG());
  const pngs = SIZES.map((size) => ({ size, data: big.resize({ width: size, height: size, quality: "best" }).toPNG() }));
  fs.writeFileSync(path.join(ROOT, "build", "icon.png"), pngs[pngs.length - 1].data);
  writeIco(path.join(ROOT, "build", "icon.ico"), pngs);
  // pictures used inside the app: header mark, sign-in screen logo, and the default PDF logo
  fs.writeFileSync(path.join(ROOT, "src", "assets", "mi-mark.png"), toSquare(letters, 256, 0.96).toPNG());
  const logo = nativeImage.createFromPath(SRC);
  fs.writeFileSync(path.join(ROOT, "src", "assets", "logo.jpg"), logo.resize({ width: 960, quality: "best" }).toJPEG(88));
  fs.writeFileSync(path.join(ROOT, "electron", "assets", "default-logo.jpg"), logo.resize({ width: 600, quality: "best" }).toJPEG(88));
  console.log("icons written:", SIZES.join(", "));
  app.quit();
});
