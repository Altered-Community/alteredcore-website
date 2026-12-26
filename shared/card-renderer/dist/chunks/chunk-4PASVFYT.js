import {
  resolveLocalizedText
} from "./chunk-DTYSRCOG.js";

// src/internal-utils.ts
var DEFAULT_ASSETS_BASE = "/assets/card-renderer";
var DEFAULT_CARDS_API = "https://cards.alteredcore.org";
var SVG_NS = "http://www.w3.org/2000/svg";
var ADOBE_RGB_TO_SRGB_MATRIX = "1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0";
var ALL_CARD_LOCALES = ["en", "fr", "es", "de", "it"];
var FEAT_COMPLETED_LINE_RE = /^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;
var CARD_FONT_MANIFEST = [
  {
    family: "HapticPro",
    weight: "400",
    style: "normal",
    woff2: "HapticPro-Regular.woff2",
    ttf: "HapticPro-Regular.ttf",
    format: "woff2",
    mime: "font/woff2",
    loadSpec: "400 24px HapticPro"
  },
  {
    family: "HapticPro",
    weight: "800",
    style: "normal",
    woff2: "HapticPro-Extrabold.woff2",
    ttf: "HapticPro-Extrabold.ttf",
    format: "woff2",
    mime: "font/woff2",
    loadSpec: "800 24px HapticPro"
  },
  {
    family: "HapticPro",
    weight: "400",
    style: "italic",
    woff2: "Jali_Greek_Variable_Italic.otf",
    format: "opentype",
    mime: "font/otf",
    loadSpec: "italic 400 24px HapticPro"
  },
  {
    family: "alteredicons",
    weight: "normal",
    style: "normal",
    woff2: "alteredicons.woff2",
    format: "woff2",
    mime: "font/woff2",
    loadSpec: "24px alteredicons"
  }
];
function cleanBase(url, fallback) {
  const trimmed = url?.trim();
  return (trimmed ? trimmed : fallback).replace(/\/+$/, "");
}
var SAFE_URL_SCHEME_RE = /^(?:https?:\/\/|\/|\.\/|\.\.\/)/i;
function sanitizeCssUrl(url, fallback = DEFAULT_ASSETS_BASE) {
  const cleaned = cleanBase(url, fallback);
  if (/[\u0000-\u001f\u007f]/.test(cleaned) || !SAFE_URL_SCHEME_RE.test(cleaned)) {
    return fallback;
  }
  return cleaned.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
var HTML_ESC = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESC[ch]);
}
function splitEffectRawLines(text) {
  return text.split(/  |\r?\n/);
}
var LruMap = class {
  constructor(maxSize) {
    this.maxSize = maxSize;
  }
  map = /* @__PURE__ */ new Map();
  get(key) {
    const hit = this.map.get(key);
    if (hit === void 0) return void 0;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }
  set(key, value) {
    this.map.delete(key);
    if (this.map.size >= this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== void 0) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }
  delete(key) {
    return this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
};

// src/text.ts
var ICONS = {
  R: { glyph: "\uE024", scale: 1, title: "Reserve" },
  J: { glyph: "\uE026", scale: 0.88, title: "Play" },
  H: { glyph: "\uE023", scale: 0.96, title: "Hand" },
  T: { glyph: "\uE027", scale: 0.98, title: "Exhaust" },
  D: { glyph: "\uE029", scale: 1.12, title: "Discard from Reserve" },
  O: { glyph: "\uE02D", scale: 0.96, title: "Ocean" },
  M: { glyph: "\uE025", scale: 0.96, title: "Mountain" },
  V: { glyph: "\uE037", scale: 0.96, title: "Forest" },
  I: { glyph: "\uE02F", scale: 0.96, title: "Support ability" }
};
var PEN_GLYPH = "\uE02E";
var CIRCLED_DIGITS = {
  "0": "\uE022",
  "1": "\uE01B",
  "2": "\uE01A",
  "3": "\uE019",
  "4": "\uE020",
  "5": "\uE01C",
  "6": "\uE01E",
  "7": "\uE01D",
  "8": "\uE01F",
  "9": "\uE021",
  X: "\uE02C"
};
var REMINDER_SCALE = 0.87;
var TOKEN_RE = /\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g;
var UNDERLINED_KEYWORDS = /* @__PURE__ */ new Set([
  // Raw API / CardsData codes
  "fleeting",
  "fleeting_char",
  "fleeting_cha_p",
  "anchored",
  "anchored_fs",
  "anchored_cha_p",
  "asleep",
  "asleep_cha_p",
  // FR (incl. gender/number inflections)
  "fugace",
  "fugaces",
  "ancr\xE9",
  "ancr\xE9e",
  "ancr\xE9s",
  "ancr\xE9es",
  "endormi",
  "endormie",
  "endormis",
  "endormies",
  // ES
  "fugacidad",
  "anclaje",
  "sue\xF1o",
  // DE
  "verg\xE4nglich",
  "verg\xE4ngliche",
  "verankert",
  "schlafend",
  // IT
  "fugaci",
  "ancorato",
  "dormiente"
]);
function isUnderlinedKeyword(keyword) {
  return UNDERLINED_KEYWORDS.has(keyword.trim().normalize("NFC").toLowerCase());
}
var EXTRA_MAIN_LINE_CHARS = 36;
var EXTRA_SUPPORT_LINE_CHARS = 55;
function rawEffectLength(text) {
  return text.replace(/#/g, "").replace(/\{[A-Za-z0-9]\}/g, "X").replace(/\[\]/g, "").replace(/\r?\n| {2,}/g, " ").trim().length;
}
function splitFeatCompletedEffect(text) {
  if (!text?.trim()) return { main: "", completed: "" };
  const rawLines = splitEffectRawLines(text);
  const idx = rawLines.findIndex((line) => FEAT_COMPLETED_LINE_RE.test(line));
  if (idx === -1) return { main: text, completed: "" };
  return {
    main: rawLines.slice(0, idx).join("\n").trim(),
    completed: rawLines.slice(idx).join("\n").trim()
  };
}
function effectLines(text, opts) {
  if (!text?.trim()) return [];
  const normalized = opts?.normalizeEmDash ? text.replace(/—/g, "-") : text;
  const totalHashes = (normalized.match(/#/g) ?? []).length;
  const allowCrossLineGold = totalHashes >= 2 && totalHashes % 2 === 0;
  const icons = opts?.icons ?? ICONS;
  let gold = false;
  return splitEffectRawLines(normalized).map((raw) => {
    const parsed = parseLine(raw, gold, allowCrossLineGold, icons);
    gold = parsed.gold;
    return parsed.parts;
  }).filter((line) => line.some((p) => p.kind !== "text" || p.text.trim().length > 0));
}
function findReminderRanges(line) {
  const ranges = /* @__PURE__ */ new Map();
  let depth = 0;
  let openIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "(") {
      if (depth === 0) openIdx = i;
      depth++;
    } else if (ch === ")" && depth > 0) {
      depth--;
      if (depth === 0 && openIdx !== -1) {
        const stripped = line.slice(openIdx + 1, i).replace(/#/g, "").replace(/\[\]/g, " ").replace(/\[|\]/g, "").replace(/\{[A-Za-z0-9]\}/g, "X").trim();
        if (/\s/.test(stripped) || stripped.length >= 12) {
          ranges.set(openIdx, i);
        }
        openIdx = -1;
      }
    }
  }
  return ranges;
}
function parseLine(line, initialGold = false, allowCrossLineGold = false, icons = ICONS) {
  const parts = [];
  const reminderRanges = findReminderRanges(line);
  let italicDepth = 0;
  let reminderEnd = -1;
  let gold = allowCrossLineGold ? initialGold : false;
  const push = (text, style = {}) => {
    if (!text) return;
    const isReminder = reminderEnd !== -1;
    const s = {
      ...style,
      ...italicDepth > 0 || isReminder ? { italic: true } : {},
      ...isReminder ? { reminder: true } : {},
      ...gold ? { gold: true } : {}
    };
    const last = parts[parts.length - 1];
    if (last?.kind === "text" && sameStyle(last, s)) {
      last.text += text;
    } else {
      parts.push({ kind: "text", text, ...s });
    }
  };
  let at = 0;
  for (const m of line.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    push(line.slice(at, idx));
    at = idx + m[0].length;
    const [all, link, keyword, code] = m;
    const isReminder = reminderEnd !== -1;
    if (link !== void 0) {
      push(link, { bold: true, underline: true });
    } else if (all === "[]") {
      push(" ");
    } else if (keyword !== void 0) {
      push(keyword, isUnderlinedKeyword(keyword) ? { bold: true, underline: true } : { bold: true });
    } else if (all === "#") {
      if (gold) {
        gold = false;
      } else if (allowCrossLineGold || line.indexOf("#", at) !== -1) {
        gold = true;
      } else {
        push("#");
      }
    } else if (code !== void 0) {
      const upper = code.toUpperCase();
      const icon = icons[upper];
      if (icon) {
        parts.push({
          kind: "icon",
          ...icon,
          ...gold ? { gold: true } : {},
          ...isReminder ? { reminder: true } : {}
        });
      } else if (CIRCLED_DIGITS[upper]) {
        parts.push({
          kind: "number",
          glyph: CIRCLED_DIGITS[upper],
          text: upper,
          ...gold ? { gold: true } : {},
          ...isReminder ? { reminder: true } : {}
        });
      } else {
        push(code, { bold: true });
      }
    } else if (all === "(") {
      const end = reminderRanges.get(idx);
      if (end !== void 0) {
        reminderEnd = end;
        italicDepth++;
        push("(");
      } else {
        push("(");
        italicDepth++;
      }
    } else {
      if (reminderEnd === idx) {
        push(")");
        italicDepth = Math.max(0, italicDepth - 1);
        reminderEnd = -1;
      } else {
        italicDepth = Math.max(0, italicDepth - 1);
        push(")");
      }
    }
  }
  push(line.slice(at));
  return { parts, gold: allowCrossLineGold ? gold : false };
}
function sameStyle(a, b) {
  return !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline && !!a.gold === !!b.gold && !!a.reminder === !!b.reminder;
}
function isBulletLine(line) {
  const first = line[0];
  return first?.kind === "text" && /^\s*•/.test(first.text);
}
function linesHtml(lines, opts) {
  const tag = opts?.lineTag ?? "span";
  const baseClass = opts?.lineClass ?? (tag === "span" ? "ac-card-line" : "");
  return lines.map((line) => {
    const cls = baseClass ? isBulletLine(line) ? `${baseClass} is-bullet` : baseClass : "";
    const attr = cls ? ` class="${cls}"` : "";
    return `<${tag}${attr}>${line.map(partHtml).join("")}</${tag}>`;
  }).join("");
}
function partHtml(part) {
  if (part.kind === "icon") {
    const label = escapeHtml(part.title);
    const cls2 = ["glyph", part.reminder && "rem", part.gold && "gold"].filter(Boolean).join(" ");
    const baseScale = Number(part.scale);
    const scale = Number.isFinite(baseScale) ? part.reminder ? +(baseScale * REMINDER_SCALE).toFixed(3) : baseScale : 1;
    return `<span class="${cls2}" role="img" style="font-size:${scale}em" aria-label="${label}" title="${label}">${escapeHtml(part.glyph)}</span>`;
  }
  if (part.kind === "number") {
    const cls2 = ["num", part.reminder && "rem", part.gold && "gold"].filter(Boolean).join(" ");
    return `<span class="${cls2}" role="img" aria-label="${escapeHtml(part.text)}">${escapeHtml(part.glyph)}</span>`;
  }
  const cls = [part.bold && "b", part.italic && "i", part.reminder && "rem", part.underline && "u", part.gold && "gold"].filter(Boolean).join(" ");
  return `<span${cls ? ` class="${cls}"` : ""}>${escapeHtml(part.text)}</span>`;
}
function printedLength(lines) {
  const chars = lines.reduce(
    (n, line) => n + line.reduce((m, p) => m + (p.kind === "text" ? p.text.length : 1), 0),
    0
  );
  return chars + Math.max(0, lines.length - 1);
}
function echoText(value, locale = "en") {
  if (!value) return "";
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => resolveLocalizedText(v, locale)).filter(Boolean).join("  ");
}
function cardEffects(card, locale = "en") {
  return {
    main: effectLines(resolveLocalizedText(card.mainEffect, locale)),
    echo: effectLines(echoText(card.echoEffect, locale))
  };
}
function stepSize(length, base, steps) {
  return steps.reduce((size, [from, px]) => length >= from ? px : size, base);
}
function effectFontPx(length, lineCount = 1, maxBasePx = 31, compactNarrow = false) {
  if (compactNarrow) {
    const effective2 = length + Math.max(0, lineCount - 1) * 18;
    const px2 = stepSize(effective2, 29, [[95, 26], [135, 24], [175, 22], [220, 20], [270, 18]]);
    return Math.min(maxBasePx, px2);
  }
  const effective = length + Math.max(0, lineCount - 3) * EXTRA_MAIN_LINE_CHARS;
  const px = stepSize(effective, 31, [[210, 28], [290, 26], [370, 24], [460, 21], [560, 19], [680, 17]]);
  return Math.min(maxBasePx, px);
}
function supportFontPx(length, lineCount = 1) {
  const effective = length + Math.max(0, lineCount - 2) * EXTRA_SUPPORT_LINE_CHARS;
  return stepSize(effective, 25, [[120, 22], [180, 19], [250, 16], [330, 14]]);
}

export {
  DEFAULT_ASSETS_BASE,
  DEFAULT_CARDS_API,
  SVG_NS,
  ADOBE_RGB_TO_SRGB_MATRIX,
  ALL_CARD_LOCALES,
  CARD_FONT_MANIFEST,
  cleanBase,
  sanitizeCssUrl,
  escapeHtml,
  splitEffectRawLines,
  LruMap,
  ICONS,
  PEN_GLYPH,
  CIRCLED_DIGITS,
  isUnderlinedKeyword,
  EXTRA_MAIN_LINE_CHARS,
  EXTRA_SUPPORT_LINE_CHARS,
  rawEffectLength,
  splitFeatCompletedEffect,
  effectLines,
  findReminderRanges,
  linesHtml,
  printedLength,
  echoText,
  cardEffects,
  effectFontPx,
  supportFontPx
};
//# sourceMappingURL=chunk-4PASVFYT.js.map
