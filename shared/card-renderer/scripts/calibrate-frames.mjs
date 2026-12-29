#!/usr/bin/env node
/**
 * Calibrates the 333 OFFICIAL card frame PNGs in `assets/card-renderer/frames/OFFICIAL/`:
 * 1. Converts raw Adobe RGB (1998) pixel values (exported without an ICC profile) to true sRGB
 *    and embeds the standard PNG `sRGB` chunk (makes the script 100% idempotent).
 * 2. Fixes flattened Photoshop glow/scrim artifacts on Unique frames (`*_U_FRAME_*.png`):
 *    - turns muddy lemon-yellow orb/gem glow halos into clean luminous warm-white halos,
 *    - neutralizes the yellowed subtype bar into cool translucent silver-white and removes
 *      the yellow bleed below it,
 *    - converts the chalky mid-grey lower backdrop into a sleek translucent black vignette.
 * 3. Tightens the oversized dull-blue Rare gem halo (`*_R_FRAME_*.png` & `*_PROWESS_R_*.png`)
 *    into a crisp cyan glow matching official Equinox scans, and softens Rare subtype bar alpha.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRAMES_ROOT = path.resolve(__dirname, '../../../assets/card-renderer/frames/OFFICIAL');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Standard IEEE 802.3 CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function readPng(filePath, forceDecode = false) {
  const buf = fs.readFileSync(filePath);
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error(`Not a PNG: ${filePath}`);
  let off = 8;
  let w = 0;
  let h = 0;
  let hasSrgb = false;
  let physData = null;
  const idats = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      const bd = data[8];
      const ct = data[9];
      if (bd !== 8 || ct !== 6) throw new Error(`Unsupported PNG format (bd=${bd}, ct=${ct}): ${filePath}`);
    } else if (type === 'sRGB') {
      hasSrgb = true;
    } else if (type === 'pHYs') {
      physData = Buffer.from(data);
    } else if (type === 'IDAT') {
      idats.push(data);
    }
    off += 12 + len;
    if (type === 'IEND') break;
  }
  if (hasSrgb && !forceDecode) return { w, h, hasSrgb: true, physData, data: null };

  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = w * 4;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const dst = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? dst[x - 4] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= 4 ? prev[x - 4] : 0;
      let v = row[x];
      if (ft === 1) v = (v + a) & 255;
      else if (ft === 2) v = (v + b) & 255;
      else if (ft === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (ft === 4) v = (v + paeth(a, b, c)) & 255;
      dst[x] = v;
    }
  }
  return { w, h, hasSrgb: false, physData, data: out };
}

function writePng(filePath, w, h, rgba, physData) {
  const stride = w * 4;
  const filtered = Buffer.alloc(h * (stride + 1));
  const cand = [Buffer.alloc(stride), Buffer.alloc(stride), Buffer.alloc(stride), Buffer.alloc(stride), Buffer.alloc(stride)];

  for (let y = 0; y < h; y++) {
    const row = rgba.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? rgba.subarray((y - 1) * stride, y * stride) : null;
    let bestF = 0;
    let bestScore = Infinity;

    for (let f = 0; f <= 4; f++) {
      const buf = cand[f];
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= 4 ? row[x - 4] : 0;
        const b = prev ? prev[x] : 0;
        const c = prev && x >= 4 ? prev[x - 4] : 0;
        let d = row[x];
        if (f === 1) d = (d - a) & 255;
        else if (f === 2) d = (d - b) & 255;
        else if (f === 3) d = (d - ((a + b) >> 1)) & 255;
        else if (f === 4) d = (d - paeth(a, b, c)) & 255;
        buf[x] = d;
        score += d < 128 ? d : 256 - d;
      }
      if (score < bestScore) {
        bestScore = score;
        bestF = f;
      }
    }
    const rowOff = y * (stride + 1);
    filtered[rowOff] = bestF;
    cand[bestF].copy(filtered, rowOff + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const chunks = [
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('sRGB', Buffer.from([0])), // Perceptual sRGB intent
  ];
  if (physData) chunks.push(makeChunk('pHYs', physData));
  chunks.push(makeChunk('IDAT', zlib.deflateSync(filtered, { level: 9 })));
  chunks.push(makeChunk('IEND', Buffer.alloc(0)));
  fs.writeFileSync(filePath, Buffer.concat(chunks));
}

// Adobe RGB (1998) gamma LUT + exact linear sRGB encoder
const ADOBE_POW = new Float32Array(256);
for (let i = 0; i < 256; i++) ADOBE_POW[i] = Math.pow(i / 255, 2.19921875);
function toSrgb(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return Math.round((v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
}

function rareGemHaloBand(fileName) {
  if (/_R_FRAME_(?:CHARACTER|SPELL)_/.test(fileName)) return [0, 56];
  if (/_R_FRAME_PERMANENT_(?:T1|T4)/.test(fileName) || /_FRAME_PROWESS_R_(?:F[A-Z]{2}_)?T1/.test(fileName)) return [420, 505];
  if (/_R_FRAME_PERMANENT_T2/.test(fileName) || /_FRAME_PROWESS_R_(?:F[A-Z]{2}_)?T2/.test(fileName)) return [345, 428];
  if (/_R_FRAME_PERMANENT_(?:T3|FULL)/.test(fileName)) return [492, 576];
  return null;
}

function calibratePixels(data, w, h, fileName) {
  const isUnique = /_U_FRAME_/.test(fileName);
  // Equinox exported these two families in sRGB already: converting them again oversaturates them.
  const isAlreadySrgb = /_FRAME_PROWESS_|_EXALTED_PERMANENT_/.test(fileName);
  const rareGemBand = rareGemHaloBand(fileName);
  const isRareTopHeader = /_R_FRAME_(?:CHARACTER|SPELL)_/.test(fileName);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      let a = data[i + 3];
      if (a === 0) continue;

      // 1. Convert raw Adobe RGB (1998) -> sRGB
      const isUniqueGoldBar =
        isUnique && y >= 32 && y <= 108 && x >= 150 && x <= 645 && a >= 245 && r > 150 && g > 110 && r > b + 35;
      const lr = ADOBE_POW[r];
      const lg = ADOBE_POW[g];
      const lb = ADOBE_POW[b];
      const sr = toSrgb(1.3983 * lr - 0.3983 * lg);
      const sg = toSrgb(lg);
      const sb = toSrgb(-0.0429 * lg + 1.0429 * lb);

      if (isUniqueGoldBar) {
        r = Math.round(r * 0.85 + sr * 0.15);
        g = Math.round(g * 0.96);
        b = Math.round(Math.min(255, b * 1.06));
      } else if (!isAlreadySrgb) {
        r = sr;
        g = sg;
        b = sb;
      }

      if (isUnique) {
        // 2a. Top-left mana orb muddy yellow halo -> luminous warm-white soft glow
        if (x < 200 && y < 195 && a < 245 && r > b + 15 && g > b + 10) {
          const t = a / 255;
          r = Math.round(r * 0.25 + 255 * 0.75);
          g = Math.round(g * 0.25 + 247 * 0.75);
          b = Math.round(b * 0.20 + 225 * 0.80);
          a = Math.round(a * Math.pow(t, 0.55) * 0.68);
        }
        // 2b. Top diamond yellow sunburst & upper rim yellow fringe -> clean warm-white glow
        else if (x >= 180 && x <= 645 && y < 56 && a < 245 && r > b + 12) {
          r = Math.round(r * 0.30 + 255 * 0.70);
          g = Math.round(g * 0.30 + 251 * 0.70);
          b = Math.round(b * 0.25 + 240 * 0.75);
          a = Math.round(a * 0.80);
        }
        // 2c. Subtype bar -> cool translucent silver-white instead of creamy yellow
        else if (x >= 165 && x <= 628 && y >= 102 && y <= 139 && r > 180 && g > 175 && b > 140) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          r = Math.round(Math.min(255, lum * 0.93));
          g = Math.round(Math.min(255, lum * 0.97));
          b = Math.round(Math.min(255, lum * 1.02));
          a = Math.round(a * 0.80);
        }
        // 2d. Yellow bleed hanging below subtype bar -> remove/soften
        else if (x >= 155 && x <= 635 && y > 138 && y <= 195 && a < 160 && r > b + 15) {
          a = Math.round(a * 0.12);
          r = 255;
          g = 248;
          b = 230;
        }
        // 2e. Bottom dark effect scrim -> sleek translucent black vignette instead of chalky grey
        if (y >= 495 && y <= 955 && a > 0 && a < 252) {
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (chroma < 26 && lum < 145) {
            r = Math.round(r * 0.18);
            g = Math.round(g * 0.20);
            b = Math.round(b * 0.24);
            a = Math.round(a * 0.92);
          }
        }
      }

      if (rareGemBand) {
        const [minY, maxY] = rareGemBand;
        if (x >= 250 && x <= 495 && y >= minY && y <= maxY && a < 245 && b > r + 15) {
          const t = a / 255;
          r = Math.round(r * 0.45 + 140 * 0.55);
          g = Math.round(g * 0.45 + 215 * 0.55);
          b = Math.round(Math.min(255, b * 0.65 + 255 * 0.35));
          a = Math.round(a * Math.pow(t, 1.0) * 0.65);
        }
      }

      if (isRareTopHeader && x >= 165 && x <= 628 && y >= 102 && y <= 140 && a >= 180 && a <= 215 && r > 180 && g > 180 && b > 180) {
        a = Math.round(a * 0.88);
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
}

function walkPngs(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkPngs(p, out);
    else if (ent.name.toLowerCase().endsWith('.png')) out.push(p);
  }
  return out;
}

const files = walkPngs(FRAMES_ROOT);
let processed = 0;
let skipped = 0;
let failed = [];
let beforeBytes = 0;
let afterBytes = 0;

for (const filePath of files) {
  const prevSize = fs.statSync(filePath).size;
  beforeBytes += prevSize;
  let png;
  try {
    png = readPng(filePath);
  } catch (err) {
    failed.push(`${path.relative(FRAMES_ROOT, filePath)} (${err.code || err.message})`);
    afterBytes += prevSize;
    continue;
  }
  if (png.hasSrgb) {
    skipped++;
    afterBytes += prevSize;
    continue;
  }
  calibratePixels(png.data, png.w, png.h, path.basename(filePath));
  writePng(filePath, png.w, png.h, png.data, png.physData);
  afterBytes += fs.statSync(filePath).size;
  processed++;
}

console.log(
  `Calibrated ${processed} OFFICIAL frame PNGs (${skipped} already sRGB skipped, ${failed.length} skipped due to corrupt/truncated source). Size: ${(beforeBytes / 1048576).toFixed(2)} MB -> ${(afterBytes / 1048576).toFixed(2)} MB`,
);
if (failed.length) {
  console.error('Corrupt/truncated source PNGs:', failed);
  process.exitCode = 1;
}

// 4. Recalibrate flat chalky-grey boxes on Exalted Permanent frames (AX/OR T1..T4) -> sleek translucent dark smoke
function recalibrateExaltedPermanents() {
  let updated = 0;
  for (const faction of ['AX', 'OR']) {
    for (const t of [1, 2, 3, 4]) {
      const filePath = path.join(FRAMES_ROOT, faction, `ALT_${faction}_E_FRAME_EXALTED_PERMANENT_T${t}.png`);
      if (!fs.existsSync(filePath)) continue;
      const png = readPng(filePath, true);
      const { w, h, data } = png;
      let changed = 0;
      for (let y = 605; y <= 972 && y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180 || a > 230) continue;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (chroma < 20 && lum >= 70 && lum <= 130) {
            data[i] = 8;
            data[i + 1] = 9;
            data[i + 2] = 12;
            data[i + 3] = 156;
            changed++;
          }
        }
      }
      if (changed > 0) {
        writePng(filePath, w, h, data, png.physData);
        updated++;
      }
    }
  }
  console.log(`Recalibrated ${updated} Exalted Permanent frame(s) to translucent dark smoke.`);
}

// 5. Generate true official Exalted Spell frames (top from SPELL_FULL, bottom from EXALTED_CHARACTER_T1..T4)
function generateExaltedSpellFrames() {
  let generated = 0;
  const splitY = 450;
  for (const faction of ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ']) {
    const spellFullPath = path.join(FRAMES_ROOT, faction, `ALT_${faction}_E_FRAME_SPELL_FULL.png`);
    if (!fs.existsSync(spellFullPath)) continue;
    const spellFull = readPng(spellFullPath, true);
    const { w, h } = spellFull;
    const stride = w * 4;
    for (const t of [1, 2, 3, 4]) {
      const charPath = path.join(FRAMES_ROOT, faction, `ALT_${faction}_E_FRAME_EXALTED_CHARACTER_T${t}.png`);
      if (!fs.existsSync(charPath)) continue;
      const charPng = readPng(charPath, true);
      if (charPng.w !== w || charPng.h !== h) {
        throw new Error(`Dimension mismatch for ${faction} T${t}: ${w}x${h} vs ${charPng.w}x${charPng.h}`);
      }
      const out = Buffer.alloc(h * stride);
      spellFull.data.copy(out, 0, 0, splitY * stride);
      charPng.data.copy(out, splitY * stride, splitY * stride, h * stride);
      const outPath = path.join(FRAMES_ROOT, faction, `ALT_${faction}_E_FRAME_EXALTED_SPELL_T${t}.png`);
      if (fs.existsSync(outPath)) {
        const existing = readPng(outPath, true);
        if (existing.w === w && existing.h === h && existing.data.equals(out)) {
          continue;
        }
      }
      writePng(outPath, w, h, out, charPng.physData ?? spellFull.physData);
      generated++;
    }
  }
  console.log(`Generated ${generated} Exalted Spell frame(s) (ALT_{F}_E_FRAME_EXALTED_SPELL_T{1..4}.png).`);
}

recalibrateExaltedPermanents();
generateExaltedSpellFrames();
