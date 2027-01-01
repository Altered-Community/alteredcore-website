#!/usr/bin/env node
/**
 * Calibrates the 333 OFFICIAL card frame PNGs in `assets/card-renderer/frames/OFFICIAL/`:
 * 1. Converts raw Adobe RGB (1998) pixel values (exported without an ICC profile) to true sRGB
 *    and embeds the standard PNG `sRGB` chunk (makes the script 100% idempotent).
 * 2. Fixes flattened Photoshop glow/scrim artifacts on Unique frames (`*_U_FRAME_*.png`):
 *    - header (see `calibrateUniqueHeader`): yellow orb/gem halos -> white, subtype bar -> translucent
 *      silver-white fading out towards the flag, banner gold matched to printed cards,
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
function toSrgbFloat(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  return (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255;
}
const toSrgb = (v) => Math.round(toSrgbFloat(v));

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (from, to, t) => from + (to - from) * t;
/** 0 below `lo`, 1 above `hi`, smooth in between. */
function smoothstep(lo, hi, v) {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

// Unique header settings, as printed by `unique-frames/fit.py` (fitted on nine official set 2 and set 3 cards).
const UNIQUE_HEADER_HEIGHT = 200;
const UNIQUE_FLAG_X = 629;
const UNIQUE_GOLD = [[1.1028, -21.95], [0.9223, 7.62], [0.7465, 20.71]]; // [gain, offset] for r, g, b
const UNIQUE_ORB_HALO = [252, 241, 240];
const UNIQUE_GEM_HALO = [250, 240, 221];
const UNIQUE_RAW_GLOW = [253, 196, 48]; // yellow glow lying over the subtype bar in the raw frames
const UNIQUE_BAR_TINT = [1.0099, 0.9826, 0.9774];

function isInsideUniqueGem(x, y) {
  if (y < 32 || y > 57) return false;
  return Math.abs(x - 372) < (y < 39 ? 25 + (y - 32) * 0.75 : 30 - (y - 39) * 1.5);
}

/** Median subtype bar colour, sampled at its centre where neither glow nor shadow reaches. */
function uniqueBarColour(data, w) {
  const samples = [[], [], []];
  for (let y = 112; y <= 136; y++) {
    for (let x = 330; x <= 460; x++) {
      const px = adobeToSrgb(data, (y * w + x) * 4);
      for (let c = 0; c < 3; c++) samples[c].push(px[c]);
    }
  }
  return samples.map((values) => values.sort((m, n) => m - n)[values.length >> 1]);
}

function adobeToSrgb(data, i) {
  const lr = ADOBE_POW[data[i]];
  const lg = ADOBE_POW[data[i + 1]];
  const lb = ADOBE_POW[data[i + 2]];
  return [toSrgbFloat(1.3983 * lr - 0.3983 * lg), toSrgbFloat(lg), toSrgbFloat(-0.0429 * lg + 1.0429 * lb)];
}

/**
 * Converts and recolours the header (rows 0-199) of a raw Unique frame.
 * Each output pixel only depends on the same input pixel (colour, opacity) and its position:
 * no contour is redrawn. Halo and banner gold are told apart by their green/red ratio
 * (about 0.91 for the halo, 0.77 for the gold). Blending is done on premultiplied colours.
 */
function calibrateUniqueHeader(data, w) {
  const bar = uniqueBarColour(data, w);
  const glowAxis = UNIQUE_RAW_GLOW.map((v, c) => v - bar[c]);
  const glowAxisSq = glowAxis.reduce((sum, v) => sum + v * v, 0);
  const mix = (from, to, t) => from.map((v, n) => lerp(v, to[n], t));
  const premultiply = (rgb, alpha) => [rgb[0] * alpha, rgb[1] * alpha, rgb[2] * alpha, alpha];

  for (let y = 0; y < UNIQUE_HEADER_HEIGHT; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] === 0) continue;
      const a = data[i + 3] / 255;
      const rgb = adobeToSrgb(data, i);
      const [r, g, b] = rgb;
      const hue = g / Math.max(r, 1);
      const leftOfFlag = x < UNIQUE_FLAG_X;
      const inGem = isInsideUniqueGem(x, y);

      // 2a. Banner gold
      let gold = rgb;
      if (a >= 0.9 && leftOfFlag && y >= 32 && y < 114 && !inGem && Math.hypot(x - 128, y - 119) > 42) {
        const max = Math.max(r, g, b);
        const saturation = (max - Math.min(r, g, b)) / Math.max(max, 1);
        const weight = clamp((saturation - 0.25) / 0.35, 0, 1) * clamp((x - 118) / 50, 0, 1);
        gold = rgb.map((v, c) => lerp(v, clamp(v * UNIQUE_GOLD[c][0] + UNIQUE_GOLD[c][1], 0, 255), weight));
      }
      const structure = premultiply(gold, a);

      // 2b. Orb and gem halos: yellow -> white
      const gemSide = clamp((x - 150) / 40, 0, 1);
      const haloAlpha = lerp(0.8 * a + 0.2 * a ** 8, 0.8 * a ** 1.15 + 0.2 * a ** 8, gemSide);
      const whiteCore = a > 0.9 ? smoothstep(150, 230, b) * gemSide : 0;
      const haloColour = mix(mix(UNIQUE_ORB_HALO, UNIQUE_GEM_HALO, gemSide), [255, 255, 255], whiteCore);
      const halo = premultiply(haloColour, haloAlpha);

      let out = structure;
      if (!leftOfFlag) {
        if (y < 48) out = mix(structure, halo, smoothstep(130, 180, r) * smoothstep(0.7, 0.82, hue));
      } else if (y >= 100 && x >= 165) {
        if (a < 1) {
          // 2c. Subtype bar: split into flag shadow, glow and bar, then restack with new opacities
          const lit = x >= 600 ? 1 - clamp(1 - r / 246, 0, 1) * clamp((x - 600) / 8, 0, 1) : 1;
          const shadow = a * (1 - lit);
          const alpha = clamp((a * lit) / Math.max(1 - shadow, 0.02), 0, 1);
          const along = rgb.reduce((sum, v, c) => sum + (clamp(v / Math.max(lit, 0.05), 0, 255) - bar[c]) * glowAxis[c], 0);
          const glow = clamp(along / glowAxisSq, 0, 1) * alpha;
          const barAlpha = 0.959 * Math.max(alpha - glow, 0) ** 1.2;
          const glowAlpha = 0.304 * glow;
          out = bar.map(
            (v, c) => (v * UNIQUE_BAR_TINT[c] * barAlpha * (1 - glowAlpha) + UNIQUE_ORB_HALO[c] * glowAlpha) * (1 - shadow),
          );
          out.push(shadow + (glowAlpha + barAlpha * (1 - glowAlpha)) * (1 - shadow));
          out = mix(out, halo, 1 - smoothstep(165, 187, x));
          // Nearly opaque gold is the antialiased banner edge: keep it
          if (y <= 114) out = mix(out, structure, (1 - smoothstep(0.77, 0.87, hue)) * smoothstep(0.89, 0.95, a));
        }
      } else {
        // The halo is opaque around the gem, so above the banner it is also recognised by its hue
        const byHue = y < 48 && x >= 170 && !inGem ? smoothstep(0.83, 0.9, hue) : 0;
        out = mix(structure, halo, Math.max(1 - smoothstep(0.94, 1, a), byHue));
      }

      const outAlpha = Math.max(out[3], 0.004);
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(clamp(out[c] / outAlpha, 0, 255));
      data[i + 3] = Math.round(out[3] * 255);
    }
  }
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

  if (isUnique) calibrateUniqueHeader(data, w);

  for (let y = isUnique ? UNIQUE_HEADER_HEIGHT : 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      let a = data[i + 3];
      if (a === 0) continue;

      // 1. Convert raw Adobe RGB (1998) -> sRGB
      const lr = ADOBE_POW[r];
      const lg = ADOBE_POW[g];
      const lb = ADOBE_POW[b];
      const sr = toSrgb(1.3983 * lr - 0.3983 * lg);
      const sg = toSrgb(lg);
      const sb = toSrgb(-0.0429 * lg + 1.0429 * lb);

      if (!isAlreadySrgb) {
        r = sr;
        g = sg;
        b = sb;
      }

      if (isUnique) {
        // 2d. Bottom dark effect scrim -> sleek translucent black vignette instead of chalky grey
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
