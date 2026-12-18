// src/types.ts
var DEFAULT_BG_TRANSFORM = {
  zoom: 100,
  x: 50,
  y: 50,
  flipX: false
};

// src/cdn.ts
var DEFAULT_CDN_URL = "https://cdn.alteredcore.org";
var SUPPORTED_LOCALES = ["en", "fr", "es", "de", "it"];
var ADOBE_RGB_CDN_SETS = /* @__PURE__ */ new Set(["CORE", "COREKS", "ALIZE", "BISE", "CYCLONE", "EOLE"]);
var ADOBE_RGB_CDN_ART_RE = /(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;
function isAdobeRgbCdnSet(set) {
  return Boolean(set && ADOBE_RGB_CDN_SETS.has(set.trim().toUpperCase()));
}
function needsAdobeRgbToSrgbCorrection(url) {
  if (!url) return false;
  if (/^data:|^blob:/i.test(url)) return false;
  if (/\/community\//i.test(url)) return false;
  const match = ADOBE_RGB_CDN_ART_RE.exec(url);
  if (!match) return false;
  return ADOBE_RGB_CDN_SETS.has(match[1].toUpperCase());
}
var FULL_LOCALE_KEY = {
  en: "en_US",
  fr: "fr_FR",
  es: "es_ES",
  de: "de_DE",
  it: "it_IT"
};
function normalizeLocale(locale) {
  const short = (locale ?? "en").trim().toLowerCase().slice(0, 2);
  return SUPPORTED_LOCALES.includes(short) ? short : "en";
}
function resolveLocalizedText(value, locale = "en") {
  if (value == null) return "";
  if (typeof value === "string") return value;
  const short = normalizeLocale(locale);
  const full = FULL_LOCALE_KEY[short];
  return value[short] || value[full] || value["en"] || value["en_US"] || Object.values(value).find((v) => typeof v === "string" && v.length > 0) || "";
}
var CARD_REF_RE = /^([A-Z]+)_([A-Z0-9]+)_([A-Z]+)_([A-Z]{2})_(\d+)_([A-Z]\d*)(?:_(\d+))?$/i;
var UNIQUE_REF_RE = /^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;
function isCardReference(ref) {
  return /^(?:ALT|FAN)_[A-Z0-9]+_[A-Z]+_[A-Z]{2}_\d+_[A-Z]\d*(?:_\d+)?$/i.test(ref.trim());
}
function parseCardReference(ref) {
  const m = CARD_REF_RE.exec(ref.trim().toUpperCase());
  if (!m) return null;
  return {
    prefix: m[1],
    set: m[2],
    product: m[3],
    faction: m[4],
    number: m[5].padStart(2, "0"),
    rarity: m[6],
    serial: m[7] ?? null
  };
}
function setOfReference(ref) {
  return ref.trim().split("_")[1] ?? "";
}
function factionOfReference(ref) {
  return ref.trim().split("_")[3] ?? "";
}
function isFanReference(ref) {
  return ref.trim().toUpperCase().startsWith("FAN_");
}
function isUniqueReference(ref) {
  return UNIQUE_REF_RE.test(ref.trim());
}
function uniqueCardId(ref) {
  return UNIQUE_REF_RE.exec(ref.trim())?.[1] ?? null;
}
function assetRefOf(ref) {
  return ref.trim().replace(/_U_\d+$/i, "_U");
}
function heroPortraitRef(ref, preserveVariant = false) {
  const trimmed = ref.trim().toUpperCase();
  if (!trimmed || trimmed.length > 80 || !/^[A-Z0-9_]+$/.test(trimmed)) return "";
  const raw = trimmed.split("_");
  if (raw.length < 6 || raw[0] !== "ALT" && raw[0] !== "FAN" || raw.slice(0, 6).some((part) => !part)) {
    return "";
  }
  if (raw.length > 6 && raw[1] === "DUSTERCB") {
    return `${raw[0]}_DUSTER_A_${raw[3]}_${raw[4]}_${raw[5]}`;
  }
  if (preserveVariant) {
    return trimmed;
  }
  const p = raw.slice(0, 6);
  p[1] = p[1].replace(/(?:TOP|CB|OP)$/, "");
  if (!p[1]) return "";
  if (p[1] === "BISE") p[1] = "CORE";
  if (p[2] === "A" || p[2] === "P") p[2] = "B";
  return p.join("_");
}
function rarityFromReference(ref) {
  const m = /_([CRUE])\d*(?:_\d+)?$/i.exec(ref.trim());
  switch (m?.[1]?.toUpperCase()) {
    case "R":
      return "RARE";
    case "U":
      return "UNIQUE";
    case "E":
      return "EXALTED";
    default:
      return "COMMON";
  }
}
function appendVersion(url, version) {
  const v = typeof version === "number" && Number.isFinite(version) && version > 0 ? Math.floor(version) : 0;
  return v > 0 ? `${url}?v=${v}` : url;
}
function cleanBase(url) {
  return (url?.trim() || DEFAULT_CDN_URL).replace(/\/+$/, "");
}
function cleanCommunityBase(opts = {}) {
  return (opts.communityCdnUrl?.trim() || opts.cdnUrl?.trim() || DEFAULT_CDN_URL).replace(/\/+$/, "");
}
function safeSegment(value) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") return null;
  return encodeURIComponent(trimmed);
}
function cardImageUrl(ref, opts = {}) {
  const cleanRef = ref.trim();
  const segLocale = safeSegment(normalizeLocale(opts.locale));
  const segSet = safeSegment(setOfReference(cleanRef));
  const segRef = safeSegment(cleanRef);
  if (!segLocale || !segSet || !segRef) return "";
  if (isFanReference(cleanRef) || opts.hasCommunityImages) {
    const base2 = cleanCommunityBase(opts);
    return appendVersion(`${base2}/community/cards/${segLocale}/${segSet}/${segRef}.webp`, opts.imageVersion);
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/${segLocale}/${segSet}/${segRef}.webp`;
}
function cardAssetUrl(ref, opts = {}) {
  const cleanRef = ref.trim();
  const segSet = safeSegment(setOfReference(cleanRef));
  const segAsset = safeSegment(assetRefOf(cleanRef));
  if (!segSet || !segAsset) return "";
  if (isFanReference(cleanRef) || opts.hasCommunityImages) {
    const base2 = cleanCommunityBase(opts);
    return appendVersion(`${base2}/community/cards/assets/${segSet}/${segAsset}.webp`, opts.imageVersion);
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/assets/${segSet}/${segAsset}.webp`;
}
function heroPortraitUrl(ref, opts = {}) {
  const isCommunity = isFanReference(ref) || Boolean(opts.hasCommunityImages);
  const heroRef = heroPortraitRef(ref, isCommunity);
  if (!heroRef) return "";
  if (isCommunity) {
    const base2 = cleanCommunityBase(opts);
    return appendVersion(`${base2}/community/cards/hero/${heroRef}_1.webp`, opts.imageVersion);
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/hero/${heroRef}_1.webp`;
}
function uniqueArtUrls(ref, frame = "T1", opts = {}) {
  const cleanRef = ref.trim();
  const rawId = uniqueCardId(cleanRef);
  if (!rawId) return [];
  const id = rawId.toUpperCase();
  const set = setOfReference(id).toUpperCase();
  const segSet = safeSegment(set);
  const segId = safeSegment(id);
  const segFrame = safeSegment(frame.trim().toUpperCase());
  if (!segSet || !segId || !segFrame) return [];
  const isFan = isFanReference(id);
  const out = [];
  if (isFan || opts.hasCommunityImages) {
    const communityBase = cleanCommunityBase(opts);
    out.push(appendVersion(`${communityBase}/community/cards/assets/${segSet}/${segId}_U.webp`, opts.imageVersion));
  }
  if (!isFan) {
    const cdnBase = cleanBase(opts.cdnUrl);
    out.push(`${cdnBase}/illustrations/${segSet}/${segId}_U_FRAMELESS_${segFrame}.webp`);
    if (set === "COREKS") {
      const coreId = safeSegment(id.replace("_COREKS_", "_CORE_"));
      if (coreId) out.push(`${cdnBase}/illustrations/CORE/${coreId}_U_FRAMELESS_${segFrame}.webp`);
    }
    out.push(`${cdnBase}/cards/assets/${segSet}/${segId}_U.webp`);
  }
  return out;
}
function heroArtUrls(ref, opts = {}) {
  const cleanRef = ref.trim();
  const segSet = safeSegment(setOfReference(cleanRef));
  const segRef = safeSegment(cleanRef);
  if (!segSet || !segRef) return [];
  const isFan = isFanReference(cleanRef);
  const out = [];
  if (isFan || opts.hasCommunityImages) {
    const asset = cardAssetUrl(cleanRef, opts);
    if (asset) out.push(asset);
  }
  if (!isFan) {
    const cdnBase = cleanBase(opts.cdnUrl);
    out.push(
      `${cdnBase}/illustrations/${segSet}/${segRef}_FRAMELESS_T1.webp`,
      `${cdnBase}/cards/assets/${segSet}/${segRef}.webp`
    );
  }
  const cardImg = cardImageUrl(cleanRef, opts);
  if (cardImg) out.push(cardImg);
  return [...new Set(out)];
}
function cardIllustrationSources(card, frameVariant = "T1", opts = {}) {
  const ref = (card.reference ?? "").trim();
  const set = (card.set?.reference || setOfReference(ref)).trim();
  const isFan = isFanReference(ref);
  const hasCommunity = isFan || (opts.hasCommunityImages ?? card.hasCommunityImages ?? false);
  const imageVersion = opts.imageVersion ?? card.imageVersion ?? 0;
  const communityBase = cleanCommunityBase(opts);
  const cdnBase = cleanBase(opts.cdnUrl);
  const out = [];
  if (hasCommunity && ref && set) {
    const commRef = assetRefOf(ref).toUpperCase();
    const segSet = safeSegment(set.toUpperCase());
    const segCommRef = safeSegment(commRef);
    if (segSet && segCommRef) {
      out.push(appendVersion(`${communityBase}/community/cards/assets/${segSet}/${segCommRef}.webp`, imageVersion));
    }
  }
  if (!isFan) {
    if (isUniqueReference(ref)) {
      const rawId = uniqueCardId(ref);
      if (rawId && set) {
        const id = rawId.toUpperCase();
        const setUpper = set.toUpperCase();
        out.push(`${cdnBase}/illustrations/${setUpper}/${id}_U_FRAMELESS_${frameVariant}.webp`);
        if (setUpper === "COREKS") {
          out.push(`${cdnBase}/illustrations/CORE/${id.replace("_COREKS_", "_CORE_")}_U_FRAMELESS_${frameVariant}.webp`);
        }
        if (frameVariant !== "T1") {
          out.push(`${cdnBase}/illustrations/${setUpper}/${id}_U_FRAMELESS_T1.webp`);
        }
        out.push(`${cdnBase}/cards/assets/${setUpper}/${id}_U.webp`);
      }
    } else if (ref && set) {
      const refUpper = ref.toUpperCase();
      const setUpper = set.toUpperCase();
      const parts = refUpper.split("_");
      const bgref = parts.length >= 6 ? `${parts.slice(0, 5).join("_")}_${parts[5].charAt(0)}` : refUpper;
      out.push(`${cdnBase}/illustrations/${setUpper}/${bgref}_FRAMELESS_${frameVariant}.webp`);
      if (setUpper === "COREKS") {
        const coreBgref = bgref.replace("_COREKS_", "_CORE_");
        out.push(`${cdnBase}/illustrations/CORE/${coreBgref}_FRAMELESS_${frameVariant}.webp`);
      }
      if (frameVariant !== "T1") {
        out.push(`${cdnBase}/illustrations/${setUpper}/${bgref}_FRAMELESS_T1.webp`);
        if (setUpper === "COREKS") {
          const coreBgref = bgref.replace("_COREKS_", "_CORE_");
          out.push(`${cdnBase}/illustrations/CORE/${coreBgref}_FRAMELESS_T1.webp`);
        }
      }
      out.push(`${cdnBase}/cards/assets/${setUpper}/${refUpper}.webp`);
    }
  }
  if (Array.isArray(card.assets)) {
    for (const a of card.assets) {
      if (typeof a === "string" && a.length > 0 && !out.includes(a)) out.push(a);
    }
  }
  const ip = resolveLocalizedText(card.imagePath, opts.locale);
  if (ip && !out.includes(ip)) out.push(ip);
  return [...new Set(out)];
}
function communitySetLogoUrl(set, opts = {}) {
  const ref = set?.reference?.trim();
  const hasLogo = opts.setHasLogo ?? set?.hasLogo ?? false;
  if (!ref || !hasLogo) return null;
  const segRef = safeSegment(ref);
  if (!segRef) return null;
  const ext = (opts.setLogoExtension ?? set?.logoExtension ?? "svg").replace(/^\./, "").toLowerCase();
  const ver = opts.setLogoVersion ?? set?.logoVersion ?? 0;
  const base = cleanCommunityBase(opts);
  return appendVersion(`${base}/community/assets/logos/${segRef}.${ext}`, ver);
}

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
  I: { glyph: "\uE02F", scale: 0.86, title: "Initiative" }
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
var EXTRA_MAIN_LINE_CHARS = 65;
var EXTRA_SUPPORT_LINE_CHARS = 55;
var FEAT_COMPLETED_LINE_RE = /^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;
function rawEffectLength(text) {
  return text.replace(/#/g, "").replace(/\{[A-Za-z0-9]\}/g, "X").replace(/\[\]/g, "").replace(/\r?\n| {2,}/g, " ").trim().length;
}
function splitFeatCompletedEffect(text) {
  if (!text?.trim()) return { main: "", completed: "" };
  const rawLines = text.split(/  |\r?\n/);
  const idx = rawLines.findIndex((line) => FEAT_COMPLETED_LINE_RE.test(line));
  if (idx === -1) return { main: text, completed: "" };
  return {
    main: rawLines.slice(0, idx).join("\n").trim(),
    completed: rawLines.slice(idx).join("\n").trim()
  };
}
function effectLines(text) {
  if (!text?.trim()) return [];
  return text.split(/  |\r?\n/).map(parseLine).filter((line) => line.some((p) => p.kind !== "text" || p.text.trim().length > 0));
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
function parseLine(line) {
  const parts = [];
  const reminderRanges = findReminderRanges(line);
  let italicDepth = 0;
  let reminderEnd = -1;
  let gold = false;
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
      push(keyword, { bold: true });
    } else if (all === "#") {
      if (gold) {
        gold = false;
      } else if (line.indexOf("#", at) !== -1) {
        gold = true;
      } else {
        push("#");
      }
    } else if (code !== void 0) {
      const upper = code.toUpperCase();
      const icon = ICONS[upper];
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
  return parts;
}
function sameStyle(a, b) {
  return !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline && !!a.gold === !!b.gold && !!a.reminder === !!b.reminder;
}
var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
function esc(text) {
  return text.replace(/[&<>"']/g, (ch) => ESC[ch]);
}
function linesHtml(lines) {
  return lines.map((line) => `<span class="ac-card-line">${line.map(partHtml).join("")}</span>`).join("");
}
function partHtml(part) {
  if (part.kind === "icon") {
    const label = esc(part.title);
    const cls2 = ["glyph", part.reminder && "rem", part.gold && "gold"].filter(Boolean).join(" ");
    const scale = part.reminder ? +(part.scale * REMINDER_SCALE).toFixed(3) : part.scale;
    return `<span class="${cls2}" role="img" style="font-size:${scale}em" aria-label="${label}" title="${label}">${esc(part.glyph)}</span>`;
  }
  if (part.kind === "number") {
    const cls2 = ["num", part.reminder && "rem", part.gold && "gold"].filter(Boolean).join(" ");
    return `<span class="${cls2}" role="img" aria-label="${esc(part.text)}">${esc(part.glyph)}</span>`;
  }
  const cls = [part.bold && "b", part.italic && "i", part.reminder && "rem", part.underline && "u", part.gold && "gold"].filter(Boolean).join(" ");
  return `<span${cls ? ` class="${cls}"` : ""}>${esc(part.text)}</span>`;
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
  return steps.reduce((size, [from, px2]) => length >= from ? px2 : size, base);
}
function effectFontPx(length, lineCount = 1, maxBasePx = 31, compactNarrow = false) {
  if (compactNarrow) {
    const effective2 = length + Math.max(0, lineCount - 1) * 32;
    const px3 = stepSize(effective2, 28, [[75, 25], [105, 22], [135, 20], [175, 18], [220, 16]]);
    return Math.min(maxBasePx, px3);
  }
  const effective = length + Math.max(0, lineCount - 3) * EXTRA_MAIN_LINE_CHARS;
  const px2 = stepSize(effective, 31, [[180, 28], [250, 25], [330, 22], [420, 19], [520, 17], [640, 15]]);
  return Math.min(maxBasePx, px2);
}
function supportFontPx(length, lineCount = 1) {
  const effective = length + Math.max(0, lineCount - 2) * EXTRA_SUPPORT_LINE_CHARS;
  return stepSize(effective, 25, [[120, 22], [180, 19], [250, 16], [330, 14]]);
}

// src/frames.ts
var CARD_WIDTH = 744;
var CARD_HEIGHT = 1039;
var VALID_FACTIONS = ["AX", "BR", "LY", "MU", "OR", "YZ", "NE"];
var THREE_LANDMARK_HERO_RE = /_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i;
var MAIN_LONG_LINE_THRESHOLD = 4;
var FACTION_NAME_TO_CODE = {
  axiom: "AX",
  ax: "AX",
  bravos: "BR",
  br: "BR",
  lyra: "LY",
  ly: "LY",
  muna: "MU",
  mu: "MU",
  ordis: "OR",
  or: "OR",
  yzmir: "YZ",
  yz: "YZ",
  "no faction": "NE",
  neutral: "NE",
  neutre: "NE",
  ne: "NE"
};
var FACTION_CODE_TO_NAME = {
  AX: "Axiom",
  BR: "Bravos",
  LY: "Lyra",
  MU: "Muna",
  OR: "Ordis",
  YZ: "Yzmir",
  NE: ""
};
var OFFICIAL_SET_LOGOS = /* @__PURE__ */ new Set([
  "ALIZE",
  "BISE",
  "CORE",
  "COREKS",
  "CYCLONE",
  "DUSTER",
  "EOLE",
  "FUGUE"
]);
var PERMANENT_REMINDERS = {
  landmark: {
    en: "(Play me in your Landmarks. I can't gain Fleeting.)",
    fr: "(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",
    es: "(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",
    de: "(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",
    it: "(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"
  },
  expedition: {
    en: "(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",
    fr: "(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",
    es: "(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",
    de: "(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",
    it: "(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"
  },
  feat: {
    en: "(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",
    fr: "(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",
    es: "(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",
    de: "(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",
    it: "(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"
  },
  token_landmark: {
    en: "(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",
    fr: "(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",
    es: "(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",
    de: "(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",
    it: "(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"
  }
};
function permanentReminderText(kind, locale) {
  return PERMANENT_REMINDERS[kind][locale] ?? PERMANENT_REMINDERS[kind].en;
}
var HERO_STAT_LABELS = {
  en: { reserve: "RESERVE", landmarks: "LANDMARKS" },
  fr: { reserve: "R\xC9SERVE", landmarks: "REP\xC8RES" },
  es: { reserve: "RESERVA", landmarks: "HITOS" },
  de: { reserve: "RESERVE", landmarks: "WAHRZEICHEN" },
  it: { reserve: "RISERVA", landmarks: "FULCRI" }
};
function heroStatLabels(locale) {
  return HERO_STAT_LABELS[locale] ?? HERO_STAT_LABELS.en;
}
function resolveFactionCode(card) {
  const code = card.faction?.code?.trim().toUpperCase();
  if (code && VALID_FACTIONS.includes(code)) {
    return code;
  }
  const name = card.faction?.name?.trim().toLowerCase();
  if (name && FACTION_NAME_TO_CODE[name]) {
    return FACTION_NAME_TO_CODE[name];
  }
  const fromRef = factionOfReference(card.reference ?? "").toUpperCase();
  if (VALID_FACTIONS.includes(fromRef)) {
    return fromRef;
  }
  return "AX";
}
function resolveRarityRef(card) {
  const raw = (card.cardRarity?.reference ?? card.rarity?.reference ?? rarityFromReference(card.reference ?? "")).trim().toUpperCase();
  if (raw === "RARE" || raw === "R" || raw === "R1" || raw === "R2") return "RARE";
  if (raw === "EXALTED" || raw === "E") return "EXALTED";
  if (raw === "UNIQUE" || raw === "U") return "UNIQUE";
  return "COMMON";
}
function cardTypeRef(card) {
  return (card.cardType?.reference ?? "").trim().toUpperCase();
}
function hasSubtype(card, ref) {
  const target = ref.toUpperCase();
  return (card.cardSubTypes ?? []).some((s) => (s.reference ?? "").trim().toUpperCase() === target);
}
function isOutOfFactionRef(ref) {
  return /_R2(?:_|$)/i.test(ref.trim());
}
function isFeatPermanent(card) {
  const type = cardTypeRef(card);
  return (type === "PERMANENT" || type === "LANDMARK_PERMANENT") && hasSubtype(card, "FEAT");
}
function isExpeditionPermanent(card) {
  const type = cardTypeRef(card);
  return type === "EXPEDITION_PERMANENT" || (type === "PERMANENT" || type === "LANDMARK_PERMANENT") && hasSubtype(card, "EXPEDITION");
}
function isLandmarkPermanent(card) {
  const type = cardTypeRef(card);
  return !isExpeditionPermanent(card) && !isFeatPermanent(card) && (type === "PERMANENT" || type === "LANDMARK_PERMANENT");
}
function hasTokenRecallCost(card) {
  return cardTypeRef(card) === "TOKEN" && typeof card.recallCost === "number" && Number.isFinite(card.recallCost) && card.recallCost > 0;
}
function selectFrameType(card, locale = "en") {
  const explicit = card.forge?.frameType;
  if (explicit && explicit in FRAME_LAYOUTS) {
    return explicit;
  }
  const type = cardTypeRef(card);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const mainRaw = resolveLocalizedText(card.mainEffect, locale);
  const eff1 = rawEffectLength(mainRaw);
  const mainLineCount = effectLines(mainRaw).length;
  const hasEcho = echoText(card.echoEffect, locale).trim().length > 0;
  const longMain = eff1 >= 200 || mainLineCount >= MAIN_LONG_LINE_THRESHOLD;
  const tier = hasEcho ? longMain ? 2 : 1 : longMain ? 4 : 3;
  const longPerm = eff1 >= 155 || mainLineCount >= 3;
  const permTier = hasEcho ? longPerm ? 2 : 1 : longPerm ? 4 : 3;
  if (type === "HERO") return "hero_c_1";
  if (type === "TOKEN_LANDMARK_PERMANENT") {
    return faction === "NE" ? "tok_ne_perm" : "tok_perm";
  }
  if (type === "TOKEN_MANA") {
    return "tok_mana";
  }
  if (type === "TOKEN") {
    if (hasTokenRecallCost(card)) {
      const longRecall = eff1 >= 70 || mainLineCount >= 2;
      return longRecall ? "tok_recall_2" : "tok_recall_1";
    }
    const longTok = eff1 >= 100 || mainLineCount >= 3;
    if (faction === "NE") return longTok ? "tok_ne_2" : "tok_ne_1";
    return longTok ? "tok_c_2" : "tok_c_1";
  }
  if (rarity === "UNIQUE") {
    return `char_u_${tier}`;
  }
  if (isFeatPermanent(card)) {
    const featParts = splitFeatCompletedEffect(mainRaw);
    const featLen = rawEffectLength(featParts.main);
    const featLines = effectLines(featParts.main).length;
    const featTier = featLen >= 135 || featLines >= 3 ? 2 : 1;
    if (rarity === "EXALTED") return `feat_e_${featTier}`;
    if (rarity === "RARE") {
      return isOutOfFactionRef(card.reference ?? "") ? `feat_r_oof_${featTier}` : `feat_r_${featTier}`;
    }
    return `feat_c_${featTier}`;
  }
  if (rarity === "EXALTED") {
    if (isLandmarkPermanent(card)) {
      if (faction === "AX" || faction === "OR") return `perm_e_${permTier}`;
      return `perm_r_${permTier}`;
    }
    if (isExpeditionPermanent(card)) return `expperm_r_${permTier}`;
    if (type === "SPELL") return `spell_e_${tier}`;
    return `char_e_${tier}`;
  }
  const rCode = rarity === "RARE" ? "r" : "c";
  if (isExpeditionPermanent(card)) return `expperm_${rCode}_${permTier}`;
  if (isLandmarkPermanent(card)) return `perm_${rCode}_${permTier}`;
  if (type === "SPELL") return `spell_${rCode}_${tier}`;
  return `char_${rCode}_${tier}`;
}
function frameVariantOf(frameType) {
  if (frameType.endsWith("_2")) return "T2";
  if (frameType.endsWith("_3")) return "T3";
  if (frameType.endsWith("_4")) return "T4";
  return "T1";
}
var FRAME_LAYOUTS = {
  // Character Common
  char_c_1: { category: "character", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_c_2: { category: "character", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_c_3: { category: "character", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  char_c_4: { category: "character", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.3, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Character Rare
  char_r_1: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_r_2: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_r_3: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  char_r_4: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.3, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Character Unique
  char_u_1: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.1, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_u_2: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 53, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_u_3: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.5, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  char_u_4: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 62.7, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  // Character Exalted
  char_e_1: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 61.4, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_e_2: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 53.8, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_e_3: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 69.1, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  char_e_4: { category: "character", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 61.6, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  // Permanent Common
  perm_c_1: { category: "landpermanent", blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  perm_c_2: { category: "landpermanent", blackBleed: true, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  perm_c_3: { category: "landpermanent", blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  perm_c_4: { category: "landpermanent", blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27 },
  // Permanent Rare
  perm_r_1: { category: "landpermanent", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  perm_r_2: { category: "landpermanent", blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  perm_r_3: { category: "landpermanent", blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  perm_r_4: { category: "landpermanent", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "landmark", effectsX: 8, boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27 },
  // Permanent Exalted (AX/OR non-Feat Constructions, e.g. Sanctuaire d'Hélios)
  perm_e_1: { category: "landpermanent", blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.7, permanentTextColor: "#FFFFFF", permanentReminderKind: "landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27, compactNarrow: true },
  perm_e_2: { category: "landpermanent", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#FFFFFF", permanentReminderKind: "landmark", effectsX: 8, boxTop: 69, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27 },
  perm_e_3: { category: "landpermanent", blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.7, permanentTextColor: "#FFFFFF", permanentReminderKind: "landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27, compactNarrow: true },
  perm_e_4: { category: "landpermanent", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#FFFFFF", permanentReminderKind: "landmark", effectsX: 8, boxTop: 69, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27 },
  // Expedition Permanent Common (uses OFFICIAL PERMANENT C T1-T4 frames)
  expperm_c_1: { category: "exppermanent", blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  expperm_c_2: { category: "exppermanent", blackBleed: true, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  expperm_c_3: { category: "exppermanent", blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  expperm_c_4: { category: "exppermanent", blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27 },
  // Expedition Permanent Rare (uses OFFICIAL PERMANENT R T1-T4 frames)
  expperm_r_1: { category: "exppermanent", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  expperm_r_2: { category: "exppermanent", blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  expperm_r_3: { category: "exppermanent", blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  expperm_r_4: { category: "exppermanent", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "expedition", effectsX: 8, boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27 },
  // Feats / Prouesses (uses OFFICIAL PROWESS C / R / R_F{F} / E T1-T2 frames)
  feat_c_1: { category: "feat", blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "feat", effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  feat_c_2: { category: "feat", blackBleed: true, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "feat", effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  feat_r_1: { category: "feat", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "feat", effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  feat_r_2: { category: "feat", blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "feat", effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  feat_r_oof_1: { category: "feat", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#000000", permanentReminderKind: "feat", effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  feat_r_oof_2: { category: "feat", blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#000000", permanentReminderKind: "feat", effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: "#000000", hasEchoBox: true, maxEffectPx: 27 },
  feat_e_1: { category: "feat", blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: "#FFFFFF", permanentReminderKind: "feat", effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: "#FFFFFF", hasEchoBox: true, maxEffectPx: 27 },
  feat_e_2: { category: "feat", blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: "#FFFFFF", permanentReminderKind: "feat", effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: "#FFFFFF", hasEchoBox: true, maxEffectPx: 27 },
  // Spell Common
  spell_c_1: { category: "spell", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_c_2: { category: "spell", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_c_3: { category: "spell", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  spell_c_4: { category: "spell", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Spell Rare
  spell_r_1: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_r_2: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_r_3: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  spell_r_4: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Spell Exalted (uses E_FRAME_SPELL_FULL + translucent dark Exalted panel)
  spell_e_1: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true, exaltedSpellPanel: true },
  spell_e_2: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true, exaltedSpellPanel: true },
  spell_e_3: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, exaltedSpellPanel: true },
  spell_e_4: { category: "spell", blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.3, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, exaltedSpellPanel: true },
  // Hero
  hero_c_1: { category: "hero", blackBleed: false, cardNameY: 9.15, cardTypeY: 13.45, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: true, effectsX: 8, boxTop: 68.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Tokens
  tok_c_1: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_c_2: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  tok_recall_1: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_recall_2: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  tok_perm: { category: "token", blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "token_landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_ne_1: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_ne_2: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  tok_mana: { category: "token", blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_ne_perm: { category: "token", blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "token_landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true }
};
function frameAssetPath(faction, frameType) {
  if (frameType === "tok_mana") {
    return "frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png";
  }
  if (faction === "NE") {
    if (frameType === "tok_ne_perm" || frameType === "tok_perm") {
      return "frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";
    }
    if (frameType === "tok_ne_2" || frameType === "tok_c_2") {
      return "frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";
    }
    if (frameType.startsWith("tok_")) {
      return "frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";
    }
    faction = "AX";
  }
  const f = faction;
  const t = frameType.slice(-1);
  if (frameType.startsWith("char_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith("char_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith("char_u_")) return `frames/OFFICIAL/${f}/ALT_${f}_U_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith("char_e_")) return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_CHARACTER_T${t}.png`;
  if (frameType.startsWith("perm_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith("perm_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith("perm_e_")) {
    if (f === "AX" || f === "OR") return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_PERMANENT_T${t}.png`;
    return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  }
  if (frameType.startsWith("expperm_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith("expperm_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  if (frameType === "feat_c_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T1.png`;
  if (frameType === "feat_c_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T2.png`;
  if (frameType === "feat_r_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T1.png`;
  if (frameType === "feat_r_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T2.png`;
  if (frameType === "feat_r_oof_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T1.png`;
  if (frameType === "feat_r_oof_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T2.png`;
  if (frameType === "feat_e_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T1.png`;
  if (frameType === "feat_e_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T2.png`;
  if (frameType.startsWith("spell_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith("spell_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith("spell_e_")) return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_SPELL_FULL.png`;
  if (frameType === "hero_c_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_HERO.png`;
  if (frameType === "tok_c_1" || frameType === "tok_ne_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN_T0.png`;
  if (frameType === "tok_c_2" || frameType === "tok_ne_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN_T3.png`;
  if (frameType === "tok_recall_1") return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_TOKEN_RECALL_T0.png`;
  if (frameType === "tok_recall_2") return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_TOKEN_RECALL_T3.png`;
  if (frameType === "tok_perm" || frameType === "tok_ne_perm") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN-PERMANENT.png`;
  return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_CHARACTER_T1.png`;
}
function biomeVariants(values) {
  const nonZero = values.filter((v) => v > 0);
  const max = Math.max(...values);
  const min = nonZero.length ? Math.min(...nonZero) : null;
  const allNonZero = values.every((v) => v > 0);
  return values.map((v) => {
    if (v === 0) return "zero";
    if (v === max && values.filter((x) => x === max).length === 1 && nonZero.length >= 2) return "best";
    if (v === min && nonZero.filter((x) => x === min).length === 1 && allNonZero) return "small";
    return "normal";
  });
}
var BADGE_VARIANT_FILE = {
  zero: "ZERO",
  small: "SMALL",
  normal: "MID",
  best: "BIG"
};
var BIOME_SPECS = [
  { key: "forest", file: "FOREST", row: "f", label: "Forest" },
  { key: "mountain", file: "MOUNTAIN", row: "m", label: "Mountain" },
  { key: "ocean", file: "OCEAN", row: "o", label: "Ocean" }
];
function collectorNumberOf(card, locale) {
  const explicit = card.collectorNumberFormatedId ?? card.collectorNumberFormatted;
  if (explicit) {
    const loc = locale?.trim().toUpperCase().slice(0, 2);
    if (loc && /^(EN|FR|ES|DE|IT)$/.test(loc) && /-(?:EN|FR|ES|DE|IT)$/i.test(explicit)) {
      return explicit.replace(/-(?:EN|FR|ES|DE|IT)$/i, `-${loc}`);
    }
    return explicit;
  }
  const ref = card.reference ?? "";
  const parts = ref.split("_");
  const collector = parts.length >= 6 ? parts.slice(3).join("-") : ref;
  const code = card.set?.code ?? "";
  return code ? `${code}-${collector}` : collector;
}
function typeLineOf(card, locale = "en") {
  const type = resolveLocalizedText(card.cardType?.name, locale);
  const subs = (card.cardSubTypes ?? []).map((s) => resolveLocalizedText(s.name, locale)).filter(Boolean).join(", ");
  if (subs) return `${type} - ${subs}`;
  if (cardTypeRef(card) === "HERO" && type) {
    const fName = card.faction?.name?.trim() || FACTION_CODE_TO_NAME[resolveFactionCode(card)];
    if (fName && !type.toLowerCase().includes(fName.toLowerCase())) {
      const short = locale.trim().toLowerCase().slice(0, 2);
      if (short === "en") return `${fName} ${type}`;
      if (short === "de") return `${fName}-${type}`;
      return `${type} ${fName}`;
    }
  }
  return type;
}
function artistNameOf(card) {
  if (card.artists?.length) {
    const names = card.artists.map((a) => a.name || a.nickName || "").filter(Boolean);
    if (names.length) return names.join(" - ");
  }
  if (typeof card.artist === "string") return card.artist;
  if (card.artist && typeof card.artist === "object") return card.artist.name ?? card.artist.nickName ?? "";
  return "";
}

// src/rare-diff.ts
var MIN_FUZZY_LINE_RATIO = 0.35;
var HASH_WRAPPED_RE = /^#.+#$/;
var REMINDER_PAREN_RE = /\((?!\{[A-Za-z]\}\))[^)]*\)/g;
var TOKEN_RE2 = /\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g;
var LEADING_PREFIX_RE = /^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i;
var PUNCT_ONLY_RE = /^[.,;:!?—]+$/;
var SENTENCE_END_PUNCT_RE = /^[.!?]+$/;
function isRareDiffMarked(value) {
  return typeof value === "string" && HASH_WRAPPED_RE.test(value.trim());
}
function stripRareDiffMarker(value) {
  if (value === null || value === void 0) return "";
  return String(value).trim().replace(/^#(.+)#$/, "$1");
}
function numericStat(display, direct) {
  if (display !== void 0 && display !== null && display !== "") {
    const n = Number(stripRareDiffMarker(display));
    if (Number.isFinite(n)) return Math.round(n);
  }
  if (direct !== void 0 && direct !== null && Number.isFinite(Number(direct))) {
    return Math.round(Number(direct));
  }
  return null;
}
function resolveRareStatDiffs(card, commonCard) {
  if (resolveRarityRef(card) !== "RARE") {
    return { mainCost: false, recallCost: false, forest: false, mountain: false, ocean: false };
  }
  const statDiffs = (marked, rareVal, commonVal) => {
    if (marked) return true;
    if (!commonCard || rareVal === null) return false;
    return rareVal !== commonVal;
  };
  return {
    mainCost: statDiffs(
      isRareDiffMarked(card.displayCosts?.main),
      numericStat(card.displayCosts?.main, card.mainCost),
      commonCard ? numericStat(commonCard.displayCosts?.main, commonCard.mainCost) : null
    ),
    recallCost: statDiffs(
      isRareDiffMarked(card.displayCosts?.recall),
      numericStat(card.displayCosts?.recall, card.recallCost),
      commonCard ? numericStat(commonCard.displayCosts?.recall, commonCard.recallCost) : null
    ),
    forest: statDiffs(
      isRareDiffMarked(card.displayPowers?.forest),
      numericStat(card.displayPowers?.forest, card.forestPower),
      commonCard ? numericStat(commonCard.displayPowers?.forest, commonCard.forestPower) : null
    ),
    mountain: statDiffs(
      isRareDiffMarked(card.displayPowers?.mountain),
      numericStat(card.displayPowers?.mountain, card.mountainPower),
      commonCard ? numericStat(commonCard.displayPowers?.mountain, commonCard.mountainPower) : null
    ),
    ocean: statDiffs(
      isRareDiffMarked(card.displayPowers?.ocean),
      numericStat(card.displayPowers?.ocean, card.oceanPower),
      commonCard ? numericStat(commonCard.displayPowers?.ocean, commonCard.oceanPower) : null
    )
  };
}
function splitSlotLines(text) {
  if (!text?.trim()) return [];
  return text.split(/  |\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
}
function stripReminders(text) {
  if (!text.trim()) return "";
  return text.replace(REMINDER_PAREN_RE, "").trim();
}
function splitReminderSegments(line) {
  const out = [];
  let pos = 0;
  for (const m of line.matchAll(REMINDER_PAREN_RE)) {
    const idx = m.index ?? 0;
    if (idx > pos) out.push({ isReminder: false, text: line.slice(pos, idx) });
    out.push({ isReminder: true, text: m[0] });
    pos = idx + m[0].length;
  }
  if (pos < line.length) out.push({ isReminder: false, text: line.slice(pos) });
  return out;
}
function isWhitespaceOnly(text) {
  return /^\s+$/.test(text);
}
function normalizeToken(token) {
  return token.replace(/\u00a0/g, " ").replace(/’/g, "'").toLowerCase();
}
function normalizePrefix(prefix) {
  return prefix.trim().replace(/^\[+|\]+$/g, "").toUpperCase();
}
function nonSpaceNormTokens(body) {
  if (!body.trim()) return [];
  const out = [];
  for (const m of body.matchAll(TOKEN_RE2)) {
    if (!isWhitespaceOnly(m[0])) out.push(normalizeToken(m[0]));
  }
  return out;
}
function lcsLength(a, b) {
  const dp = new Array(b.length + 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    let prev = 0;
    for (let j = 0; j < b.length; j++) {
      const cur = dp[j + 1];
      dp[j + 1] = a[i] === b[j] ? prev + 1 : Math.max(dp[j + 1], dp[j]);
      prev = cur;
    }
  }
  return dp[b.length];
}
function wrapNonSpace(text) {
  let start = 0;
  while (start < text.length && /\s/.test(text[start])) start++;
  let end = text.length;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return text;
  return `${text.slice(0, start)}#${text.slice(start, end)}#${text.slice(end)}`;
}
function highlightSingleLine(commonLine, rareLine) {
  if (!rareLine.trim() || rareLine.includes("#")) return rareLine;
  const segments = splitReminderSegments(rareLine);
  if (commonLine === null) {
    return segments.map((s) => s.isReminder ? s.text : wrapNonSpace(s.text)).join("");
  }
  const commonTokens = nonSpaceNormTokens(stripReminders(commonLine));
  const bodyTokens = [];
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].isReminder) continue;
    for (const m of segments[s].text.matchAll(TOKEN_RE2)) {
      bodyTokens.push({ segIndex: s, text: m[0], isSpace: isWhitespaceOnly(m[0]) });
    }
  }
  const wordIndices = [];
  for (let i2 = 0; i2 < bodyTokens.length; i2++) {
    if (!bodyTokens[i2].isSpace) wordIndices.push(i2);
  }
  if (wordIndices.length === 0) return rareLine;
  if (commonTokens.length === 0) {
    return segments.map((s) => s.isReminder ? s.text : wrapNonSpace(s.text)).join("");
  }
  const n = commonTokens.length;
  const mCount = wordIndices.length;
  const rareNorm = wordIndices.map((idx) => normalizeToken(bodyTokens[idx].text));
  const dp = Array.from({ length: n + 1 }, () => new Array(mCount + 1).fill(0));
  for (let i2 = n - 1; i2 >= 0; i2--) {
    for (let j2 = mCount - 1; j2 >= 0; j2--) {
      dp[i2][j2] = commonTokens[i2] === rareNorm[j2] ? dp[i2 + 1][j2 + 1] + 1 : Math.max(dp[i2 + 1][j2], dp[i2][j2 + 1]);
    }
  }
  const matchedRare = new Array(bodyTokens.length).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < mCount) {
    if (commonTokens[i] === rareNorm[j]) {
      matchedRare[wordIndices[j]] = true;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  const isDiff = new Array(bodyTokens.length).fill(false);
  for (const idx of wordIndices) {
    isDiff[idx] = !matchedRare[idx];
  }
  for (let pos = 1; pos < wordIndices.length - 1; pos++) {
    const idx = wordIndices[pos];
    const prevIdx = wordIndices[pos - 1];
    const nextIdx = wordIndices[pos + 1];
    if (!isDiff[idx] && isDiff[prevIdx] && isDiff[nextIdx] && bodyTokens[idx].segIndex === bodyTokens[prevIdx].segIndex && bodyTokens[idx].segIndex === bodyTokens[nextIdx].segIndex) {
      const tok = bodyTokens[idx].text;
      if (tok.length <= 3 || PUNCT_ONLY_RE.test(tok)) {
        isDiff[idx] = true;
      }
    }
  }
  if (wordIndices.length > 1) {
    const lastIdx = wordIndices[wordIndices.length - 1];
    const prevIdx = wordIndices[wordIndices.length - 2];
    if (!isDiff[lastIdx] && isDiff[prevIdx] && bodyTokens[lastIdx].segIndex === bodyTokens[prevIdx].segIndex && SENTENCE_END_PUNCT_RE.test(bodyTokens[lastIdx].text)) {
      let firstUnchanged = -1;
      let allAfterLeadDiff = true;
      for (let pos = 0; pos < wordIndices.length - 1; pos++) {
        if (!isDiff[wordIndices[pos]]) {
          if (pos === 0 && LEADING_PREFIX_RE.test(bodyTokens[wordIndices[pos]].text)) {
            firstUnchanged = pos;
            continue;
          }
          if (pos === 1 && firstUnchanged === 0 && PUNCT_ONLY_RE.test(bodyTokens[wordIndices[pos]].text)) {
            continue;
          }
          allAfterLeadDiff = false;
          break;
        }
      }
      if (allAfterLeadDiff) {
        isDiff[lastIdx] = true;
      }
    }
  }
  for (let k = 1; k < bodyTokens.length - 1; k++) {
    if (bodyTokens[k].isSpace && isDiff[k - 1] && isDiff[k + 1] && bodyTokens[k].segIndex === bodyTokens[k - 1].segIndex && bodyTokens[k].segIndex === bodyTokens[k + 1].segIndex) {
      isDiff[k] = true;
    }
  }
  const out = [];
  let tokPos = 0;
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].isReminder) {
      out.push(segments[s].text);
      continue;
    }
    let inHighlight = false;
    while (tokPos < bodyTokens.length && bodyTokens[tokPos].segIndex === s) {
      if (isDiff[tokPos] && !inHighlight) {
        out.push("#");
        inHighlight = true;
      } else if (!isDiff[tokPos] && inHighlight) {
        out.push("#");
        inHighlight = false;
      }
      out.push(bodyTokens[tokPos].text);
      tokPos++;
    }
    if (inHighlight) out.push("#");
  }
  return out.join("");
}
function highlightRareEffectDiff(commonSlot, rareSlot) {
  if (!rareSlot?.trim()) return rareSlot ?? "";
  if (rareSlot.includes("#")) return rareSlot;
  const commonLines = splitSlotLines(commonSlot);
  const rareLines = splitSlotLines(rareSlot);
  if (rareLines.length === 0) return rareSlot;
  const commonBodies = commonLines.map(stripReminders);
  const rareBodies = rareLines.map(stripReminders);
  const commonNorms = commonBodies.map(nonSpaceNormTokens);
  const rareNorms = rareBodies.map(nonSpaceNormTokens);
  const usedCommon = /* @__PURE__ */ new Set();
  const matched = /* @__PURE__ */ new Map();
  for (let ri = 0; ri < rareNorms.length; ri++) {
    for (let ci = 0; ci < commonNorms.length; ci++) {
      if (usedCommon.has(ci)) continue;
      if (rareNorms[ri].length === commonNorms[ci].length && rareNorms[ri].every((t, k) => t === commonNorms[ci][k])) {
        matched.set(ri, ci);
        usedCommon.add(ci);
        break;
      }
    }
  }
  const candidates = [];
  for (let ri = 0; ri < rareNorms.length; ri++) {
    if (matched.has(ri)) continue;
    for (let ci = 0; ci < commonNorms.length; ci++) {
      if (usedCommon.has(ci)) continue;
      const denom = commonNorms[ci].length + rareNorms[ri].length;
      if (denom === 0) continue;
      const ratio = 2 * lcsLength(commonNorms[ci], rareNorms[ri]) / denom;
      if (ratio >= MIN_FUZZY_LINE_RATIO) {
        candidates.push({ ratio, ri, ci });
      }
    }
  }
  candidates.sort((a, b) => b.ratio - a.ratio || a.ri - b.ri || a.ci - b.ci);
  for (const { ri, ci } of candidates) {
    if (!matched.has(ri) && !usedCommon.has(ci)) {
      matched.set(ri, ci);
      usedCommon.add(ci);
    }
  }
  for (let ri = 0; ri < rareBodies.length; ri++) {
    if (matched.has(ri)) continue;
    const rm = LEADING_PREFIX_RE.exec(rareBodies[ri]);
    if (!rm) continue;
    const rPrefix = normalizePrefix(rm[1]);
    for (let ci = 0; ci < commonBodies.length; ci++) {
      if (usedCommon.has(ci)) continue;
      const cm = LEADING_PREFIX_RE.exec(commonBodies[ci]);
      if (cm && normalizePrefix(cm[1]) === rPrefix) {
        matched.set(ri, ci);
        usedCommon.add(ci);
        break;
      }
    }
  }
  return rareLines.map((rl, ri) => {
    const ci = matched.get(ri);
    return highlightSingleLine(ci !== void 0 ? commonLines[ci] : null, rl);
  }).join("\n");
}

// node_modules/qrcode-generator/dist/qrcode.mjs
var qrcode = function(typeNumber, errorCorrectionLevel) {
  const PAD0 = 236;
  const PAD1 = 17;
  let _typeNumber = typeNumber;
  const _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
  let _modules = null;
  let _moduleCount = 0;
  let _dataCache = null;
  const _dataList = [];
  const _this = {};
  const makeImpl = function(test, maskPattern) {
    _moduleCount = _typeNumber * 4 + 17;
    _modules = (function(moduleCount) {
      const modules = new Array(moduleCount);
      for (let row = 0; row < moduleCount; row += 1) {
        modules[row] = new Array(moduleCount);
        for (let col = 0; col < moduleCount; col += 1) {
          modules[row][col] = null;
        }
      }
      return modules;
    })(_moduleCount);
    setupPositionProbePattern(0, 0);
    setupPositionProbePattern(_moduleCount - 7, 0);
    setupPositionProbePattern(0, _moduleCount - 7);
    setupPositionAdjustPattern();
    setupTimingPattern();
    setupTypeInfo(test, maskPattern);
    if (_typeNumber >= 7) {
      setupTypeNumber(test);
    }
    if (_dataCache == null) {
      _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
    }
    mapData(_dataCache, maskPattern);
  };
  const setupPositionProbePattern = function(row, col) {
    for (let r = -1; r <= 7; r += 1) {
      if (row + r <= -1 || _moduleCount <= row + r) continue;
      for (let c = -1; c <= 7; c += 1) {
        if (col + c <= -1 || _moduleCount <= col + c) continue;
        if (0 <= r && r <= 6 && (c == 0 || c == 6) || 0 <= c && c <= 6 && (r == 0 || r == 6) || 2 <= r && r <= 4 && 2 <= c && c <= 4) {
          _modules[row + r][col + c] = true;
        } else {
          _modules[row + r][col + c] = false;
        }
      }
    }
  };
  const getBestMaskPattern = function() {
    let minLostPoint = 0;
    let pattern = 0;
    for (let i = 0; i < 8; i += 1) {
      makeImpl(true, i);
      const lostPoint = QRUtil.getLostPoint(_this);
      if (i == 0 || minLostPoint > lostPoint) {
        minLostPoint = lostPoint;
        pattern = i;
      }
    }
    return pattern;
  };
  const setupTimingPattern = function() {
    for (let r = 8; r < _moduleCount - 8; r += 1) {
      if (_modules[r][6] != null) {
        continue;
      }
      _modules[r][6] = r % 2 == 0;
    }
    for (let c = 8; c < _moduleCount - 8; c += 1) {
      if (_modules[6][c] != null) {
        continue;
      }
      _modules[6][c] = c % 2 == 0;
    }
  };
  const setupPositionAdjustPattern = function() {
    const pos = QRUtil.getPatternPosition(_typeNumber);
    for (let i = 0; i < pos.length; i += 1) {
      for (let j = 0; j < pos.length; j += 1) {
        const row = pos[i];
        const col = pos[j];
        if (_modules[row][col] != null) {
          continue;
        }
        for (let r = -2; r <= 2; r += 1) {
          for (let c = -2; c <= 2; c += 1) {
            if (r == -2 || r == 2 || c == -2 || c == 2 || r == 0 && c == 0) {
              _modules[row + r][col + c] = true;
            } else {
              _modules[row + r][col + c] = false;
            }
          }
        }
      }
    }
  };
  const setupTypeNumber = function(test) {
    const bits = QRUtil.getBCHTypeNumber(_typeNumber);
    for (let i = 0; i < 18; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
    }
    for (let i = 0; i < 18; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
    }
  };
  const setupTypeInfo = function(test, maskPattern) {
    const data = _errorCorrectionLevel << 3 | maskPattern;
    const bits = QRUtil.getBCHTypeInfo(data);
    for (let i = 0; i < 15; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      if (i < 6) {
        _modules[i][8] = mod;
      } else if (i < 8) {
        _modules[i + 1][8] = mod;
      } else {
        _modules[_moduleCount - 15 + i][8] = mod;
      }
    }
    for (let i = 0; i < 15; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      if (i < 8) {
        _modules[8][_moduleCount - i - 1] = mod;
      } else if (i < 9) {
        _modules[8][15 - i - 1 + 1] = mod;
      } else {
        _modules[8][15 - i - 1] = mod;
      }
    }
    _modules[_moduleCount - 8][8] = !test;
  };
  const mapData = function(data, maskPattern) {
    let inc = -1;
    let row = _moduleCount - 1;
    let bitIndex = 7;
    let byteIndex = 0;
    const maskFunc = QRUtil.getMaskFunction(maskPattern);
    for (let col = _moduleCount - 1; col > 0; col -= 2) {
      if (col == 6) col -= 1;
      while (true) {
        for (let c = 0; c < 2; c += 1) {
          if (_modules[row][col - c] == null) {
            let dark = false;
            if (byteIndex < data.length) {
              dark = (data[byteIndex] >>> bitIndex & 1) == 1;
            }
            const mask = maskFunc(row, col - c);
            if (mask) {
              dark = !dark;
            }
            _modules[row][col - c] = dark;
            bitIndex -= 1;
            if (bitIndex == -1) {
              byteIndex += 1;
              bitIndex = 7;
            }
          }
        }
        row += inc;
        if (row < 0 || _moduleCount <= row) {
          row -= inc;
          inc = -inc;
          break;
        }
      }
    }
  };
  const createBytes = function(buffer, rsBlocks) {
    let offset = 0;
    let maxDcCount = 0;
    let maxEcCount = 0;
    const dcdata = new Array(rsBlocks.length);
    const ecdata = new Array(rsBlocks.length);
    for (let r = 0; r < rsBlocks.length; r += 1) {
      const dcCount = rsBlocks[r].dataCount;
      const ecCount = rsBlocks[r].totalCount - dcCount;
      maxDcCount = Math.max(maxDcCount, dcCount);
      maxEcCount = Math.max(maxEcCount, ecCount);
      dcdata[r] = new Array(dcCount);
      for (let i = 0; i < dcdata[r].length; i += 1) {
        dcdata[r][i] = 255 & buffer.getBuffer()[i + offset];
      }
      offset += dcCount;
      const rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
      const rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);
      const modPoly = rawPoly.mod(rsPoly);
      ecdata[r] = new Array(rsPoly.getLength() - 1);
      for (let i = 0; i < ecdata[r].length; i += 1) {
        const modIndex = i + modPoly.getLength() - ecdata[r].length;
        ecdata[r][i] = modIndex >= 0 ? modPoly.getAt(modIndex) : 0;
      }
    }
    let totalCodeCount = 0;
    for (let i = 0; i < rsBlocks.length; i += 1) {
      totalCodeCount += rsBlocks[i].totalCount;
    }
    const data = new Array(totalCodeCount);
    let index = 0;
    for (let i = 0; i < maxDcCount; i += 1) {
      for (let r = 0; r < rsBlocks.length; r += 1) {
        if (i < dcdata[r].length) {
          data[index] = dcdata[r][i];
          index += 1;
        }
      }
    }
    for (let i = 0; i < maxEcCount; i += 1) {
      for (let r = 0; r < rsBlocks.length; r += 1) {
        if (i < ecdata[r].length) {
          data[index] = ecdata[r][i];
          index += 1;
        }
      }
    }
    return data;
  };
  const createData = function(typeNumber2, errorCorrectionLevel2, dataList) {
    const rsBlocks = QRRSBlock.getRSBlocks(typeNumber2, errorCorrectionLevel2);
    const buffer = qrBitBuffer();
    for (let i = 0; i < dataList.length; i += 1) {
      const data = dataList[i];
      buffer.put(data.getMode(), 4);
      buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber2));
      data.write(buffer);
    }
    let totalDataCount = 0;
    for (let i = 0; i < rsBlocks.length; i += 1) {
      totalDataCount += rsBlocks[i].dataCount;
    }
    if (buffer.getLengthInBits() > totalDataCount * 8) {
      throw "code length overflow. (" + buffer.getLengthInBits() + ">" + totalDataCount * 8 + ")";
    }
    if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
      buffer.put(0, 4);
    }
    while (buffer.getLengthInBits() % 8 != 0) {
      buffer.putBit(false);
    }
    while (true) {
      if (buffer.getLengthInBits() >= totalDataCount * 8) {
        break;
      }
      buffer.put(PAD0, 8);
      if (buffer.getLengthInBits() >= totalDataCount * 8) {
        break;
      }
      buffer.put(PAD1, 8);
    }
    return createBytes(buffer, rsBlocks);
  };
  _this.addData = function(data, mode) {
    mode = mode || "Byte";
    let newData = null;
    switch (mode) {
      case "Numeric":
        newData = qrNumber(data);
        break;
      case "Alphanumeric":
        newData = qrAlphaNum(data);
        break;
      case "Byte":
        newData = qr8BitByte(data);
        break;
      case "Kanji":
        newData = qrKanji(data);
        break;
      default:
        throw "mode:" + mode;
    }
    _dataList.push(newData);
    _dataCache = null;
  };
  _this.isDark = function(row, col) {
    if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
      throw row + "," + col;
    }
    return _modules[row][col];
  };
  _this.getModuleCount = function() {
    return _moduleCount;
  };
  _this.make = function() {
    if (_typeNumber < 1) {
      let typeNumber2 = 1;
      for (; typeNumber2 < 40; typeNumber2++) {
        const rsBlocks = QRRSBlock.getRSBlocks(typeNumber2, _errorCorrectionLevel);
        const buffer = qrBitBuffer();
        for (let i = 0; i < _dataList.length; i++) {
          const data = _dataList[i];
          buffer.put(data.getMode(), 4);
          buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber2));
          data.write(buffer);
        }
        let totalDataCount = 0;
        for (let i = 0; i < rsBlocks.length; i++) {
          totalDataCount += rsBlocks[i].dataCount;
        }
        if (buffer.getLengthInBits() <= totalDataCount * 8) {
          break;
        }
      }
      _typeNumber = typeNumber2;
    }
    makeImpl(false, getBestMaskPattern());
  };
  _this.createTableTag = function(cellSize, margin) {
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    let qrHtml = "";
    qrHtml += '<table style="';
    qrHtml += " border-width: 0px; border-style: none;";
    qrHtml += " border-collapse: collapse;";
    qrHtml += " padding: 0px; margin: " + margin + "px;";
    qrHtml += '">';
    qrHtml += "<tbody>";
    for (let r = 0; r < _this.getModuleCount(); r += 1) {
      qrHtml += "<tr>";
      for (let c = 0; c < _this.getModuleCount(); c += 1) {
        qrHtml += '<td style="';
        qrHtml += " border-width: 0px; border-style: none;";
        qrHtml += " border-collapse: collapse;";
        qrHtml += " padding: 0px; margin: 0px;";
        qrHtml += " width: " + cellSize + "px;";
        qrHtml += " height: " + cellSize + "px;";
        qrHtml += " background-color: ";
        qrHtml += _this.isDark(r, c) ? "#000000" : "#ffffff";
        qrHtml += ";";
        qrHtml += '"/>';
      }
      qrHtml += "</tr>";
    }
    qrHtml += "</tbody>";
    qrHtml += "</table>";
    return qrHtml;
  };
  _this.createSvgTag = function(cellSize, margin, alt, title) {
    let opts = {};
    if (typeof arguments[0] == "object") {
      opts = arguments[0];
      cellSize = opts.cellSize;
      margin = opts.margin;
      alt = opts.alt;
      title = opts.title;
    }
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    alt = typeof alt === "string" ? { text: alt } : alt || {};
    alt.text = alt.text || null;
    alt.id = alt.text ? alt.id || "qrcode-description" : null;
    title = typeof title === "string" ? { text: title } : title || {};
    title.text = title.text || null;
    title.id = title.text ? title.id || "qrcode-title" : null;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    let c, mc, r, mr, qrSvg = "", rect;
    rect = "l" + cellSize + ",0 0," + cellSize + " -" + cellSize + ",0 0,-" + cellSize + "z ";
    qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
    qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : "";
    qrSvg += ' viewBox="0 0 ' + size + " " + size + '" ';
    qrSvg += ' preserveAspectRatio="xMinYMin meet"';
    qrSvg += title.text || alt.text ? ' role="img" aria-labelledby="' + escapeXml([title.id, alt.id].join(" ").trim()) + '"' : "";
    qrSvg += ">";
    qrSvg += title.text ? '<title id="' + escapeXml(title.id) + '">' + escapeXml(title.text) + "</title>" : "";
    qrSvg += alt.text ? '<description id="' + escapeXml(alt.id) + '">' + escapeXml(alt.text) + "</description>" : "";
    qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
    qrSvg += '<path d="';
    for (r = 0; r < _this.getModuleCount(); r += 1) {
      mr = r * cellSize + margin;
      for (c = 0; c < _this.getModuleCount(); c += 1) {
        if (_this.isDark(r, c)) {
          mc = c * cellSize + margin;
          qrSvg += "M" + mc + "," + mr + rect;
        }
      }
    }
    qrSvg += '" stroke="transparent" fill="black"/>';
    qrSvg += "</svg>";
    return qrSvg;
  };
  _this.createDataURL = function(cellSize, margin) {
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    const min = margin;
    const max = size - margin;
    return createDataURL(size, size, function(x, y) {
      if (min <= x && x < max && min <= y && y < max) {
        const c = Math.floor((x - min) / cellSize);
        const r = Math.floor((y - min) / cellSize);
        return _this.isDark(r, c) ? 0 : 1;
      } else {
        return 1;
      }
    });
  };
  _this.createImgTag = function(cellSize, margin, alt) {
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    let img = "";
    img += "<img";
    img += ' src="';
    img += _this.createDataURL(cellSize, margin);
    img += '"';
    img += ' width="';
    img += size;
    img += '"';
    img += ' height="';
    img += size;
    img += '"';
    if (alt) {
      img += ' alt="';
      img += escapeXml(alt);
      img += '"';
    }
    img += "/>";
    return img;
  };
  const escapeXml = function(s) {
    let escaped = "";
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charAt(i);
      switch (c) {
        case "<":
          escaped += "&lt;";
          break;
        case ">":
          escaped += "&gt;";
          break;
        case "&":
          escaped += "&amp;";
          break;
        case '"':
          escaped += "&quot;";
          break;
        default:
          escaped += c;
          break;
      }
    }
    return escaped;
  };
  const _createHalfASCII = function(margin) {
    const cellSize = 1;
    margin = typeof margin == "undefined" ? cellSize * 2 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    const min = margin;
    const max = size - margin;
    let y, x, r1, r2, p;
    const blocks = {
      "\u2588\u2588": "\u2588",
      "\u2588 ": "\u2580",
      " \u2588": "\u2584",
      "  ": " "
    };
    const blocksLastLineNoMargin = {
      "\u2588\u2588": "\u2580",
      "\u2588 ": "\u2580",
      " \u2588": " ",
      "  ": " "
    };
    let ascii = "";
    for (y = 0; y < size; y += 2) {
      r1 = Math.floor((y - min) / cellSize);
      r2 = Math.floor((y + 1 - min) / cellSize);
      for (x = 0; x < size; x += 1) {
        p = "\u2588";
        if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
          p = " ";
        }
        if (min <= x && x < max && min <= y + 1 && y + 1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
          p += " ";
        } else {
          p += "\u2588";
        }
        ascii += margin < 1 && y + 1 >= max ? blocksLastLineNoMargin[p] : blocks[p];
      }
      ascii += "\n";
    }
    if (size % 2 && margin > 0) {
      return ascii.substring(0, ascii.length - size - 1) + Array(size + 1).join("\u2580");
    }
    return ascii.substring(0, ascii.length - 1);
  };
  _this.createASCII = function(cellSize, margin) {
    cellSize = cellSize || 1;
    if (cellSize < 2) {
      return _createHalfASCII(margin);
    }
    cellSize -= 1;
    margin = typeof margin == "undefined" ? cellSize * 2 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    const min = margin;
    const max = size - margin;
    let y, x, r, p;
    const white = Array(cellSize + 1).join("\u2588\u2588");
    const black = Array(cellSize + 1).join("  ");
    let ascii = "";
    let line = "";
    for (y = 0; y < size; y += 1) {
      r = Math.floor((y - min) / cellSize);
      line = "";
      for (x = 0; x < size; x += 1) {
        p = 1;
        if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
          p = 0;
        }
        line += p ? white : black;
      }
      for (r = 0; r < cellSize; r += 1) {
        ascii += line + "\n";
      }
    }
    return ascii.substring(0, ascii.length - 1);
  };
  _this.renderTo2dContext = function(context, cellSize) {
    cellSize = cellSize || 2;
    const length = _this.getModuleCount();
    for (let row = 0; row < length; row++) {
      for (let col = 0; col < length; col++) {
        context.fillStyle = _this.isDark(row, col) ? "black" : "white";
        context.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
      }
    }
  };
  return _this;
};
qrcode.stringToBytes = function(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    bytes.push(c & 255);
  }
  return bytes;
};
qrcode.createStringToBytes = function(unicodeData, numChars) {
  const unicodeMap = (function() {
    const bin = base64DecodeInputStream(unicodeData);
    const read = function() {
      const b = bin.read();
      if (b == -1) throw "eof";
      return b;
    };
    let count = 0;
    const unicodeMap2 = {};
    while (true) {
      const b0 = bin.read();
      if (b0 == -1) break;
      const b1 = read();
      const b2 = read();
      const b3 = read();
      const k = String.fromCharCode(b0 << 8 | b1);
      const v = b2 << 8 | b3;
      unicodeMap2[k] = v;
      count += 1;
    }
    if (count != numChars) {
      throw count + " != " + numChars;
    }
    return unicodeMap2;
  })();
  const unknownChar = "?".charCodeAt(0);
  return function(s) {
    const bytes = [];
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i);
      if (c < 128) {
        bytes.push(c);
      } else {
        const b = unicodeMap[s.charAt(i)];
        if (typeof b == "number") {
          if ((b & 255) == b) {
            bytes.push(b);
          } else {
            bytes.push(b >>> 8);
            bytes.push(b & 255);
          }
        } else {
          bytes.push(unknownChar);
        }
      }
    }
    return bytes;
  };
};
var QRMode = {
  MODE_NUMBER: 1 << 0,
  MODE_ALPHA_NUM: 1 << 1,
  MODE_8BIT_BYTE: 1 << 2,
  MODE_KANJI: 1 << 3
};
var QRErrorCorrectionLevel = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2
};
var QRMaskPattern = {
  PATTERN000: 0,
  PATTERN001: 1,
  PATTERN010: 2,
  PATTERN011: 3,
  PATTERN100: 4,
  PATTERN101: 5,
  PATTERN110: 6,
  PATTERN111: 7
};
var QRUtil = (function() {
  const PATTERN_POSITION_TABLE = [
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
    [6, 26, 50, 74],
    [6, 30, 54, 78],
    [6, 30, 56, 82],
    [6, 30, 58, 86],
    [6, 34, 62, 90],
    [6, 28, 50, 72, 94],
    [6, 26, 50, 74, 98],
    [6, 30, 54, 78, 102],
    [6, 28, 54, 80, 106],
    [6, 32, 58, 84, 110],
    [6, 30, 58, 86, 114],
    [6, 34, 62, 90, 118],
    [6, 26, 50, 74, 98, 122],
    [6, 30, 54, 78, 102, 126],
    [6, 26, 52, 78, 104, 130],
    [6, 30, 56, 82, 108, 134],
    [6, 34, 60, 86, 112, 138],
    [6, 30, 58, 86, 114, 142],
    [6, 34, 62, 90, 118, 146],
    [6, 30, 54, 78, 102, 126, 150],
    [6, 24, 50, 76, 102, 128, 154],
    [6, 28, 54, 80, 106, 132, 158],
    [6, 32, 58, 84, 110, 136, 162],
    [6, 26, 54, 82, 110, 138, 166],
    [6, 30, 58, 86, 114, 142, 170]
  ];
  const G15 = 1 << 10 | 1 << 8 | 1 << 5 | 1 << 4 | 1 << 2 | 1 << 1 | 1 << 0;
  const G18 = 1 << 12 | 1 << 11 | 1 << 10 | 1 << 9 | 1 << 8 | 1 << 5 | 1 << 2 | 1 << 0;
  const G15_MASK = 1 << 14 | 1 << 12 | 1 << 10 | 1 << 4 | 1 << 1;
  const _this = {};
  const getBCHDigit = function(data) {
    let digit = 0;
    while (data != 0) {
      digit += 1;
      data >>>= 1;
    }
    return digit;
  };
  _this.getBCHTypeInfo = function(data) {
    let d = data << 10;
    while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
      d ^= G15 << getBCHDigit(d) - getBCHDigit(G15);
    }
    return (data << 10 | d) ^ G15_MASK;
  };
  _this.getBCHTypeNumber = function(data) {
    let d = data << 12;
    while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
      d ^= G18 << getBCHDigit(d) - getBCHDigit(G18);
    }
    return data << 12 | d;
  };
  _this.getPatternPosition = function(typeNumber) {
    return PATTERN_POSITION_TABLE[typeNumber - 1];
  };
  _this.getMaskFunction = function(maskPattern) {
    switch (maskPattern) {
      case QRMaskPattern.PATTERN000:
        return function(i, j) {
          return (i + j) % 2 == 0;
        };
      case QRMaskPattern.PATTERN001:
        return function(i, j) {
          return i % 2 == 0;
        };
      case QRMaskPattern.PATTERN010:
        return function(i, j) {
          return j % 3 == 0;
        };
      case QRMaskPattern.PATTERN011:
        return function(i, j) {
          return (i + j) % 3 == 0;
        };
      case QRMaskPattern.PATTERN100:
        return function(i, j) {
          return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 == 0;
        };
      case QRMaskPattern.PATTERN101:
        return function(i, j) {
          return i * j % 2 + i * j % 3 == 0;
        };
      case QRMaskPattern.PATTERN110:
        return function(i, j) {
          return (i * j % 2 + i * j % 3) % 2 == 0;
        };
      case QRMaskPattern.PATTERN111:
        return function(i, j) {
          return (i * j % 3 + (i + j) % 2) % 2 == 0;
        };
      default:
        throw "bad maskPattern:" + maskPattern;
    }
  };
  _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
    let a = qrPolynomial([1], 0);
    for (let i = 0; i < errorCorrectLength; i += 1) {
      a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0));
    }
    return a;
  };
  _this.getLengthInBits = function(mode, type) {
    if (1 <= type && type < 10) {
      switch (mode) {
        case QRMode.MODE_NUMBER:
          return 10;
        case QRMode.MODE_ALPHA_NUM:
          return 9;
        case QRMode.MODE_8BIT_BYTE:
          return 8;
        case QRMode.MODE_KANJI:
          return 8;
        default:
          throw "mode:" + mode;
      }
    } else if (type < 27) {
      switch (mode) {
        case QRMode.MODE_NUMBER:
          return 12;
        case QRMode.MODE_ALPHA_NUM:
          return 11;
        case QRMode.MODE_8BIT_BYTE:
          return 16;
        case QRMode.MODE_KANJI:
          return 10;
        default:
          throw "mode:" + mode;
      }
    } else if (type < 41) {
      switch (mode) {
        case QRMode.MODE_NUMBER:
          return 14;
        case QRMode.MODE_ALPHA_NUM:
          return 13;
        case QRMode.MODE_8BIT_BYTE:
          return 16;
        case QRMode.MODE_KANJI:
          return 12;
        default:
          throw "mode:" + mode;
      }
    } else {
      throw "type:" + type;
    }
  };
  _this.getLostPoint = function(qrcode2) {
    const moduleCount = qrcode2.getModuleCount();
    let lostPoint = 0;
    for (let row = 0; row < moduleCount; row += 1) {
      for (let col = 0; col < moduleCount; col += 1) {
        let sameCount = 0;
        const dark = qrcode2.isDark(row, col);
        for (let r = -1; r <= 1; r += 1) {
          if (row + r < 0 || moduleCount <= row + r) {
            continue;
          }
          for (let c = -1; c <= 1; c += 1) {
            if (col + c < 0 || moduleCount <= col + c) {
              continue;
            }
            if (r == 0 && c == 0) {
              continue;
            }
            if (dark == qrcode2.isDark(row + r, col + c)) {
              sameCount += 1;
            }
          }
        }
        if (sameCount > 5) {
          lostPoint += 3 + sameCount - 5;
        }
      }
    }
    ;
    for (let row = 0; row < moduleCount - 1; row += 1) {
      for (let col = 0; col < moduleCount - 1; col += 1) {
        let count = 0;
        if (qrcode2.isDark(row, col)) count += 1;
        if (qrcode2.isDark(row + 1, col)) count += 1;
        if (qrcode2.isDark(row, col + 1)) count += 1;
        if (qrcode2.isDark(row + 1, col + 1)) count += 1;
        if (count == 0 || count == 4) {
          lostPoint += 3;
        }
      }
    }
    for (let row = 0; row < moduleCount; row += 1) {
      for (let col = 0; col < moduleCount - 6; col += 1) {
        if (qrcode2.isDark(row, col) && !qrcode2.isDark(row, col + 1) && qrcode2.isDark(row, col + 2) && qrcode2.isDark(row, col + 3) && qrcode2.isDark(row, col + 4) && !qrcode2.isDark(row, col + 5) && qrcode2.isDark(row, col + 6)) {
          lostPoint += 40;
        }
      }
    }
    for (let col = 0; col < moduleCount; col += 1) {
      for (let row = 0; row < moduleCount - 6; row += 1) {
        if (qrcode2.isDark(row, col) && !qrcode2.isDark(row + 1, col) && qrcode2.isDark(row + 2, col) && qrcode2.isDark(row + 3, col) && qrcode2.isDark(row + 4, col) && !qrcode2.isDark(row + 5, col) && qrcode2.isDark(row + 6, col)) {
          lostPoint += 40;
        }
      }
    }
    let darkCount = 0;
    for (let col = 0; col < moduleCount; col += 1) {
      for (let row = 0; row < moduleCount; row += 1) {
        if (qrcode2.isDark(row, col)) {
          darkCount += 1;
        }
      }
    }
    const ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
    lostPoint += ratio * 10;
    return lostPoint;
  };
  return _this;
})();
var QRMath = (function() {
  const EXP_TABLE = new Array(256);
  const LOG_TABLE = new Array(256);
  for (let i = 0; i < 8; i += 1) {
    EXP_TABLE[i] = 1 << i;
  }
  for (let i = 8; i < 256; i += 1) {
    EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  }
  for (let i = 0; i < 255; i += 1) {
    LOG_TABLE[EXP_TABLE[i]] = i;
  }
  const _this = {};
  _this.glog = function(n) {
    if (n < 1) {
      throw "glog(" + n + ")";
    }
    return LOG_TABLE[n];
  };
  _this.gexp = function(n) {
    while (n < 0) {
      n += 255;
    }
    while (n >= 256) {
      n -= 255;
    }
    return EXP_TABLE[n];
  };
  return _this;
})();
var qrPolynomial = function(num, shift) {
  if (typeof num.length == "undefined") {
    throw num.length + "/" + shift;
  }
  const _num = (function() {
    let offset = 0;
    while (offset < num.length && num[offset] == 0) {
      offset += 1;
    }
    const _num2 = new Array(num.length - offset + shift);
    for (let i = 0; i < num.length - offset; i += 1) {
      _num2[i] = num[i + offset];
    }
    return _num2;
  })();
  const _this = {};
  _this.getAt = function(index) {
    return _num[index];
  };
  _this.getLength = function() {
    return _num.length;
  };
  _this.multiply = function(e) {
    const num2 = new Array(_this.getLength() + e.getLength() - 1);
    for (let i = 0; i < _this.getLength(); i += 1) {
      for (let j = 0; j < e.getLength(); j += 1) {
        num2[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i)) + QRMath.glog(e.getAt(j)));
      }
    }
    return qrPolynomial(num2, 0);
  };
  _this.mod = function(e) {
    if (_this.getLength() - e.getLength() < 0) {
      return _this;
    }
    const ratio = QRMath.glog(_this.getAt(0)) - QRMath.glog(e.getAt(0));
    const num2 = new Array(_this.getLength());
    for (let i = 0; i < _this.getLength(); i += 1) {
      num2[i] = _this.getAt(i);
    }
    for (let i = 0; i < e.getLength(); i += 1) {
      num2[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i)) + ratio);
    }
    return qrPolynomial(num2, 0).mod(e);
  };
  return _this;
};
var QRRSBlock = (function() {
  const RS_BLOCK_TABLE = [
    // L
    // M
    // Q
    // H
    // 1
    [1, 26, 19],
    [1, 26, 16],
    [1, 26, 13],
    [1, 26, 9],
    // 2
    [1, 44, 34],
    [1, 44, 28],
    [1, 44, 22],
    [1, 44, 16],
    // 3
    [1, 70, 55],
    [1, 70, 44],
    [2, 35, 17],
    [2, 35, 13],
    // 4
    [1, 100, 80],
    [2, 50, 32],
    [2, 50, 24],
    [4, 25, 9],
    // 5
    [1, 134, 108],
    [2, 67, 43],
    [2, 33, 15, 2, 34, 16],
    [2, 33, 11, 2, 34, 12],
    // 6
    [2, 86, 68],
    [4, 43, 27],
    [4, 43, 19],
    [4, 43, 15],
    // 7
    [2, 98, 78],
    [4, 49, 31],
    [2, 32, 14, 4, 33, 15],
    [4, 39, 13, 1, 40, 14],
    // 8
    [2, 121, 97],
    [2, 60, 38, 2, 61, 39],
    [4, 40, 18, 2, 41, 19],
    [4, 40, 14, 2, 41, 15],
    // 9
    [2, 146, 116],
    [3, 58, 36, 2, 59, 37],
    [4, 36, 16, 4, 37, 17],
    [4, 36, 12, 4, 37, 13],
    // 10
    [2, 86, 68, 2, 87, 69],
    [4, 69, 43, 1, 70, 44],
    [6, 43, 19, 2, 44, 20],
    [6, 43, 15, 2, 44, 16],
    // 11
    [4, 101, 81],
    [1, 80, 50, 4, 81, 51],
    [4, 50, 22, 4, 51, 23],
    [3, 36, 12, 8, 37, 13],
    // 12
    [2, 116, 92, 2, 117, 93],
    [6, 58, 36, 2, 59, 37],
    [4, 46, 20, 6, 47, 21],
    [7, 42, 14, 4, 43, 15],
    // 13
    [4, 133, 107],
    [8, 59, 37, 1, 60, 38],
    [8, 44, 20, 4, 45, 21],
    [12, 33, 11, 4, 34, 12],
    // 14
    [3, 145, 115, 1, 146, 116],
    [4, 64, 40, 5, 65, 41],
    [11, 36, 16, 5, 37, 17],
    [11, 36, 12, 5, 37, 13],
    // 15
    [5, 109, 87, 1, 110, 88],
    [5, 65, 41, 5, 66, 42],
    [5, 54, 24, 7, 55, 25],
    [11, 36, 12, 7, 37, 13],
    // 16
    [5, 122, 98, 1, 123, 99],
    [7, 73, 45, 3, 74, 46],
    [15, 43, 19, 2, 44, 20],
    [3, 45, 15, 13, 46, 16],
    // 17
    [1, 135, 107, 5, 136, 108],
    [10, 74, 46, 1, 75, 47],
    [1, 50, 22, 15, 51, 23],
    [2, 42, 14, 17, 43, 15],
    // 18
    [5, 150, 120, 1, 151, 121],
    [9, 69, 43, 4, 70, 44],
    [17, 50, 22, 1, 51, 23],
    [2, 42, 14, 19, 43, 15],
    // 19
    [3, 141, 113, 4, 142, 114],
    [3, 70, 44, 11, 71, 45],
    [17, 47, 21, 4, 48, 22],
    [9, 39, 13, 16, 40, 14],
    // 20
    [3, 135, 107, 5, 136, 108],
    [3, 67, 41, 13, 68, 42],
    [15, 54, 24, 5, 55, 25],
    [15, 43, 15, 10, 44, 16],
    // 21
    [4, 144, 116, 4, 145, 117],
    [17, 68, 42],
    [17, 50, 22, 6, 51, 23],
    [19, 46, 16, 6, 47, 17],
    // 22
    [2, 139, 111, 7, 140, 112],
    [17, 74, 46],
    [7, 54, 24, 16, 55, 25],
    [34, 37, 13],
    // 23
    [4, 151, 121, 5, 152, 122],
    [4, 75, 47, 14, 76, 48],
    [11, 54, 24, 14, 55, 25],
    [16, 45, 15, 14, 46, 16],
    // 24
    [6, 147, 117, 4, 148, 118],
    [6, 73, 45, 14, 74, 46],
    [11, 54, 24, 16, 55, 25],
    [30, 46, 16, 2, 47, 17],
    // 25
    [8, 132, 106, 4, 133, 107],
    [8, 75, 47, 13, 76, 48],
    [7, 54, 24, 22, 55, 25],
    [22, 45, 15, 13, 46, 16],
    // 26
    [10, 142, 114, 2, 143, 115],
    [19, 74, 46, 4, 75, 47],
    [28, 50, 22, 6, 51, 23],
    [33, 46, 16, 4, 47, 17],
    // 27
    [8, 152, 122, 4, 153, 123],
    [22, 73, 45, 3, 74, 46],
    [8, 53, 23, 26, 54, 24],
    [12, 45, 15, 28, 46, 16],
    // 28
    [3, 147, 117, 10, 148, 118],
    [3, 73, 45, 23, 74, 46],
    [4, 54, 24, 31, 55, 25],
    [11, 45, 15, 31, 46, 16],
    // 29
    [7, 146, 116, 7, 147, 117],
    [21, 73, 45, 7, 74, 46],
    [1, 53, 23, 37, 54, 24],
    [19, 45, 15, 26, 46, 16],
    // 30
    [5, 145, 115, 10, 146, 116],
    [19, 75, 47, 10, 76, 48],
    [15, 54, 24, 25, 55, 25],
    [23, 45, 15, 25, 46, 16],
    // 31
    [13, 145, 115, 3, 146, 116],
    [2, 74, 46, 29, 75, 47],
    [42, 54, 24, 1, 55, 25],
    [23, 45, 15, 28, 46, 16],
    // 32
    [17, 145, 115],
    [10, 74, 46, 23, 75, 47],
    [10, 54, 24, 35, 55, 25],
    [19, 45, 15, 35, 46, 16],
    // 33
    [17, 145, 115, 1, 146, 116],
    [14, 74, 46, 21, 75, 47],
    [29, 54, 24, 19, 55, 25],
    [11, 45, 15, 46, 46, 16],
    // 34
    [13, 145, 115, 6, 146, 116],
    [14, 74, 46, 23, 75, 47],
    [44, 54, 24, 7, 55, 25],
    [59, 46, 16, 1, 47, 17],
    // 35
    [12, 151, 121, 7, 152, 122],
    [12, 75, 47, 26, 76, 48],
    [39, 54, 24, 14, 55, 25],
    [22, 45, 15, 41, 46, 16],
    // 36
    [6, 151, 121, 14, 152, 122],
    [6, 75, 47, 34, 76, 48],
    [46, 54, 24, 10, 55, 25],
    [2, 45, 15, 64, 46, 16],
    // 37
    [17, 152, 122, 4, 153, 123],
    [29, 74, 46, 14, 75, 47],
    [49, 54, 24, 10, 55, 25],
    [24, 45, 15, 46, 46, 16],
    // 38
    [4, 152, 122, 18, 153, 123],
    [13, 74, 46, 32, 75, 47],
    [48, 54, 24, 14, 55, 25],
    [42, 45, 15, 32, 46, 16],
    // 39
    [20, 147, 117, 4, 148, 118],
    [40, 75, 47, 7, 76, 48],
    [43, 54, 24, 22, 55, 25],
    [10, 45, 15, 67, 46, 16],
    // 40
    [19, 148, 118, 6, 149, 119],
    [18, 75, 47, 31, 76, 48],
    [34, 54, 24, 34, 55, 25],
    [20, 45, 15, 61, 46, 16]
  ];
  const qrRSBlock = function(totalCount, dataCount) {
    const _this2 = {};
    _this2.totalCount = totalCount;
    _this2.dataCount = dataCount;
    return _this2;
  };
  const _this = {};
  const getRsBlockTable = function(typeNumber, errorCorrectionLevel) {
    switch (errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default:
        return void 0;
    }
  };
  _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {
    const rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);
    if (typeof rsBlock == "undefined") {
      throw "bad rs block @ typeNumber:" + typeNumber + "/errorCorrectionLevel:" + errorCorrectionLevel;
    }
    const length = rsBlock.length / 3;
    const list = [];
    for (let i = 0; i < length; i += 1) {
      const count = rsBlock[i * 3 + 0];
      const totalCount = rsBlock[i * 3 + 1];
      const dataCount = rsBlock[i * 3 + 2];
      for (let j = 0; j < count; j += 1) {
        list.push(qrRSBlock(totalCount, dataCount));
      }
    }
    return list;
  };
  return _this;
})();
var qrBitBuffer = function() {
  const _buffer = [];
  let _length = 0;
  const _this = {};
  _this.getBuffer = function() {
    return _buffer;
  };
  _this.getAt = function(index) {
    const bufIndex = Math.floor(index / 8);
    return (_buffer[bufIndex] >>> 7 - index % 8 & 1) == 1;
  };
  _this.put = function(num, length) {
    for (let i = 0; i < length; i += 1) {
      _this.putBit((num >>> length - i - 1 & 1) == 1);
    }
  };
  _this.getLengthInBits = function() {
    return _length;
  };
  _this.putBit = function(bit) {
    const bufIndex = Math.floor(_length / 8);
    if (_buffer.length <= bufIndex) {
      _buffer.push(0);
    }
    if (bit) {
      _buffer[bufIndex] |= 128 >>> _length % 8;
    }
    _length += 1;
  };
  return _this;
};
var qrNumber = function(data) {
  const _mode = QRMode.MODE_NUMBER;
  const _data = data;
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return _data.length;
  };
  _this.write = function(buffer) {
    const data2 = _data;
    let i = 0;
    while (i + 2 < data2.length) {
      buffer.put(strToNum(data2.substring(i, i + 3)), 10);
      i += 3;
    }
    if (i < data2.length) {
      if (data2.length - i == 1) {
        buffer.put(strToNum(data2.substring(i, i + 1)), 4);
      } else if (data2.length - i == 2) {
        buffer.put(strToNum(data2.substring(i, i + 2)), 7);
      }
    }
  };
  const strToNum = function(s) {
    let num = 0;
    for (let i = 0; i < s.length; i += 1) {
      num = num * 10 + chatToNum(s.charAt(i));
    }
    return num;
  };
  const chatToNum = function(c) {
    if ("0" <= c && c <= "9") {
      return c.charCodeAt(0) - "0".charCodeAt(0);
    }
    throw "illegal char :" + c;
  };
  return _this;
};
var qrAlphaNum = function(data) {
  const _mode = QRMode.MODE_ALPHA_NUM;
  const _data = data;
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return _data.length;
  };
  _this.write = function(buffer) {
    const s = _data;
    let i = 0;
    while (i + 1 < s.length) {
      buffer.put(
        getCode(s.charAt(i)) * 45 + getCode(s.charAt(i + 1)),
        11
      );
      i += 2;
    }
    if (i < s.length) {
      buffer.put(getCode(s.charAt(i)), 6);
    }
  };
  const getCode = function(c) {
    if ("0" <= c && c <= "9") {
      return c.charCodeAt(0) - "0".charCodeAt(0);
    } else if ("A" <= c && c <= "Z") {
      return c.charCodeAt(0) - "A".charCodeAt(0) + 10;
    } else {
      switch (c) {
        case " ":
          return 36;
        case "$":
          return 37;
        case "%":
          return 38;
        case "*":
          return 39;
        case "+":
          return 40;
        case "-":
          return 41;
        case ".":
          return 42;
        case "/":
          return 43;
        case ":":
          return 44;
        default:
          throw "illegal char :" + c;
      }
    }
  };
  return _this;
};
var qr8BitByte = function(data) {
  const _mode = QRMode.MODE_8BIT_BYTE;
  const _data = data;
  const _bytes = qrcode.stringToBytes(data);
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return _bytes.length;
  };
  _this.write = function(buffer) {
    for (let i = 0; i < _bytes.length; i += 1) {
      buffer.put(_bytes[i], 8);
    }
  };
  return _this;
};
var qrKanji = function(data) {
  const _mode = QRMode.MODE_KANJI;
  const _data = data;
  const stringToBytes2 = qrcode.stringToBytes;
  !(function(c, code) {
    const test = stringToBytes2(c);
    if (test.length != 2 || (test[0] << 8 | test[1]) != code) {
      throw "sjis not supported.";
    }
  })("\u53CB", 38726);
  const _bytes = stringToBytes2(data);
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return ~~(_bytes.length / 2);
  };
  _this.write = function(buffer) {
    const data2 = _bytes;
    let i = 0;
    while (i + 1 < data2.length) {
      let c = (255 & data2[i]) << 8 | 255 & data2[i + 1];
      if (33088 <= c && c <= 40956) {
        c -= 33088;
      } else if (57408 <= c && c <= 60351) {
        c -= 49472;
      } else {
        throw "illegal char at " + (i + 1) + "/" + c;
      }
      c = (c >>> 8 & 255) * 192 + (c & 255);
      buffer.put(c, 13);
      i += 2;
    }
    if (i < data2.length) {
      throw "illegal char at " + (i + 1);
    }
  };
  return _this;
};
var byteArrayOutputStream = function() {
  const _bytes = [];
  const _this = {};
  _this.writeByte = function(b) {
    _bytes.push(b & 255);
  };
  _this.writeShort = function(i) {
    _this.writeByte(i);
    _this.writeByte(i >>> 8);
  };
  _this.writeBytes = function(b, off, len) {
    off = off || 0;
    len = len || b.length;
    for (let i = 0; i < len; i += 1) {
      _this.writeByte(b[i + off]);
    }
  };
  _this.writeString = function(s) {
    for (let i = 0; i < s.length; i += 1) {
      _this.writeByte(s.charCodeAt(i));
    }
  };
  _this.toByteArray = function() {
    return _bytes;
  };
  _this.toString = function() {
    let s = "";
    s += "[";
    for (let i = 0; i < _bytes.length; i += 1) {
      if (i > 0) {
        s += ",";
      }
      s += _bytes[i];
    }
    s += "]";
    return s;
  };
  return _this;
};
var base64EncodeOutputStream = function() {
  let _buffer = 0;
  let _buflen = 0;
  let _length = 0;
  let _base64 = "";
  const _this = {};
  const writeEncoded = function(b) {
    _base64 += String.fromCharCode(encode(b & 63));
  };
  const encode = function(n) {
    if (n < 0) {
      throw "n:" + n;
    } else if (n < 26) {
      return 65 + n;
    } else if (n < 52) {
      return 97 + (n - 26);
    } else if (n < 62) {
      return 48 + (n - 52);
    } else if (n == 62) {
      return 43;
    } else if (n == 63) {
      return 47;
    } else {
      throw "n:" + n;
    }
  };
  _this.writeByte = function(n) {
    _buffer = _buffer << 8 | n & 255;
    _buflen += 8;
    _length += 1;
    while (_buflen >= 6) {
      writeEncoded(_buffer >>> _buflen - 6);
      _buflen -= 6;
    }
  };
  _this.flush = function() {
    if (_buflen > 0) {
      writeEncoded(_buffer << 6 - _buflen);
      _buffer = 0;
      _buflen = 0;
    }
    if (_length % 3 != 0) {
      const padlen = 3 - _length % 3;
      for (let i = 0; i < padlen; i += 1) {
        _base64 += "=";
      }
    }
  };
  _this.toString = function() {
    return _base64;
  };
  return _this;
};
var base64DecodeInputStream = function(str) {
  const _str = str;
  let _pos = 0;
  let _buffer = 0;
  let _buflen = 0;
  const _this = {};
  _this.read = function() {
    while (_buflen < 8) {
      if (_pos >= _str.length) {
        if (_buflen == 0) {
          return -1;
        }
        throw "unexpected end of file./" + _buflen;
      }
      const c = _str.charAt(_pos);
      _pos += 1;
      if (c == "=") {
        _buflen = 0;
        return -1;
      } else if (c.match(/^\s$/)) {
        continue;
      }
      _buffer = _buffer << 6 | decode(c.charCodeAt(0));
      _buflen += 6;
    }
    const n = _buffer >>> _buflen - 8 & 255;
    _buflen -= 8;
    return n;
  };
  const decode = function(c) {
    if (65 <= c && c <= 90) {
      return c - 65;
    } else if (97 <= c && c <= 122) {
      return c - 97 + 26;
    } else if (48 <= c && c <= 57) {
      return c - 48 + 52;
    } else if (c == 43) {
      return 62;
    } else if (c == 47) {
      return 63;
    } else {
      throw "c:" + c;
    }
  };
  return _this;
};
var gifImage = function(width, height) {
  const _width = width;
  const _height = height;
  const _data = new Array(width * height);
  const _this = {};
  _this.setPixel = function(x, y, pixel) {
    _data[y * _width + x] = pixel;
  };
  _this.write = function(out) {
    out.writeString("GIF87a");
    out.writeShort(_width);
    out.writeShort(_height);
    out.writeByte(128);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(255);
    out.writeByte(255);
    out.writeByte(255);
    out.writeString(",");
    out.writeShort(0);
    out.writeShort(0);
    out.writeShort(_width);
    out.writeShort(_height);
    out.writeByte(0);
    const lzwMinCodeSize = 2;
    const raster = getLZWRaster(lzwMinCodeSize);
    out.writeByte(lzwMinCodeSize);
    let offset = 0;
    while (raster.length - offset > 255) {
      out.writeByte(255);
      out.writeBytes(raster, offset, 255);
      offset += 255;
    }
    out.writeByte(raster.length - offset);
    out.writeBytes(raster, offset, raster.length - offset);
    out.writeByte(0);
    out.writeString(";");
  };
  const bitOutputStream = function(out) {
    const _out = out;
    let _bitLength = 0;
    let _bitBuffer = 0;
    const _this2 = {};
    _this2.write = function(data, length) {
      if (data >>> length != 0) {
        throw "length over";
      }
      while (_bitLength + length >= 8) {
        _out.writeByte(255 & (data << _bitLength | _bitBuffer));
        length -= 8 - _bitLength;
        data >>>= 8 - _bitLength;
        _bitBuffer = 0;
        _bitLength = 0;
      }
      _bitBuffer = data << _bitLength | _bitBuffer;
      _bitLength = _bitLength + length;
    };
    _this2.flush = function() {
      if (_bitLength > 0) {
        _out.writeByte(_bitBuffer);
      }
    };
    return _this2;
  };
  const getLZWRaster = function(lzwMinCodeSize) {
    const clearCode = 1 << lzwMinCodeSize;
    const endCode = (1 << lzwMinCodeSize) + 1;
    let bitLength = lzwMinCodeSize + 1;
    const table = lzwTable();
    for (let i = 0; i < clearCode; i += 1) {
      table.add(String.fromCharCode(i));
    }
    table.add(String.fromCharCode(clearCode));
    table.add(String.fromCharCode(endCode));
    const byteOut = byteArrayOutputStream();
    const bitOut = bitOutputStream(byteOut);
    bitOut.write(clearCode, bitLength);
    let dataIndex = 0;
    let s = String.fromCharCode(_data[dataIndex]);
    dataIndex += 1;
    while (dataIndex < _data.length) {
      const c = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;
      if (table.contains(s + c)) {
        s = s + c;
      } else {
        bitOut.write(table.indexOf(s), bitLength);
        if (table.size() < 4095) {
          if (table.size() == 1 << bitLength) {
            bitLength += 1;
          }
          table.add(s + c);
        }
        s = c;
      }
    }
    bitOut.write(table.indexOf(s), bitLength);
    bitOut.write(endCode, bitLength);
    bitOut.flush();
    return byteOut.toByteArray();
  };
  const lzwTable = function() {
    const _map = {};
    let _size = 0;
    const _this2 = {};
    _this2.add = function(key) {
      if (_this2.contains(key)) {
        throw "dup key:" + key;
      }
      _map[key] = _size;
      _size += 1;
    };
    _this2.size = function() {
      return _size;
    };
    _this2.indexOf = function(key) {
      return _map[key];
    };
    _this2.contains = function(key) {
      return typeof _map[key] != "undefined";
    };
    return _this2;
  };
  return _this;
};
var createDataURL = function(width, height, getPixel) {
  const gif = gifImage(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      gif.setPixel(x, y, getPixel(x, y));
    }
  }
  const b = byteArrayOutputStream();
  gif.write(b);
  const base64 = base64EncodeOutputStream();
  const bytes = b.toByteArray();
  for (let i = 0; i < bytes.length; i += 1) {
    base64.writeByte(bytes[i]);
  }
  base64.flush();
  return "data:image/gif;base64," + base64;
};
var qrcode_default = qrcode;
var stringToBytes = qrcode.stringToBytes;

// src/qr.ts
var QR_M_BYTES = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
function qrVersion(text) {
  const i = QR_M_BYTES.findIndex((max) => text.length + 3 <= max);
  return i === -1 ? 10 : i + 1;
}
var qrCache = /* @__PURE__ */ new Map();
function qrModules(payload) {
  const hit = qrCache.get(payload);
  if (hit) return hit;
  const code = qrcode_default(qrVersion(payload), "M");
  code.addData(payload);
  code.make();
  const n = code.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!code.isDark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && code.isDark(r, c)) c++;
      path += `M${start} ${r}h${c - start}v1H${start}z`;
    }
  }
  const value = { size: n, path };
  if (qrCache.size > 400) {
    const first = qrCache.keys().next().value;
    if (first !== void 0) qrCache.delete(first);
  }
  qrCache.set(payload, value);
  return value;
}
var NONCE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function makeQrNonce(len = 10) {
  const n = Math.max(0, len | 0);
  if (n === 0) return "";
  let out = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(n);
    crypto.getRandomValues(buf);
    for (let i = 0; i < n; i++) out += NONCE_CHARS[buf[i] % NONCE_CHARS.length];
  } else {
    for (let i = 0; i < n; i++) out += NONCE_CHARS[Math.floor(Math.random() * NONCE_CHARS.length)];
  }
  return out;
}
function buildQrPayload(reference, rarityRef, withNonce = false) {
  if (!withNonce || rarityRef.toUpperCase() === "UNIQUE") return reference;
  return `${reference}-${makeQrNonce(10)}`;
}

// src/dom.ts
var STYLE_ELEMENT_ID = "ac-card-renderer-styles";
var FONT_STYLE_ID = "ac-card-renderer-fonts";
var DEFAULT_ASSETS_BASE = "/assets/card-renderer";
var SVG_NS = "http://www.w3.org/2000/svg";
var ADOBE_RGB_TO_SRGB_MATRIX = "1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0";
var colorFilterSeq = 0;
function createAdobeRgbFilterSvg(doc, filterId) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ac-card-color-filter");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  const defs = doc.createElementNS(SVG_NS, "defs");
  const filter = doc.createElementNS(SVG_NS, "filter");
  filter.setAttribute("id", filterId);
  filter.setAttribute("color-interpolation-filters", "linearRGB");
  const matrix = doc.createElementNS(SVG_NS, "feColorMatrix");
  matrix.setAttribute("type", "matrix");
  matrix.setAttribute("values", ADOBE_RGB_TO_SRGB_MATRIX);
  filter.appendChild(matrix);
  defs.appendChild(filter);
  svg.appendChild(defs);
  return svg;
}
function cleanBase2(url) {
  return (url && url.trim() ? url : DEFAULT_ASSETS_BASE).replace(/\/+$/, "");
}
function esc2(value) {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}
function cardCqw(px2) {
  return `${(px2 / CARD_WIDTH * 100).toFixed(3)}cqw`;
}
function normalizeBgTransform(input) {
  const zoom = Number.isFinite(input?.zoom) ? Math.min(300, Math.max(100, Number(input.zoom))) : DEFAULT_BG_TRANSFORM.zoom;
  const x = Number.isFinite(input?.x) ? Math.min(100, Math.max(0, Number(input.x))) : DEFAULT_BG_TRANSFORM.x;
  const y = Number.isFinite(input?.y) ? Math.min(100, Math.max(0, Number(input.y))) : DEFAULT_BG_TRANSFORM.y;
  const flipX = Boolean(input?.flipX);
  return { zoom, x, y, flipX };
}
function buildFontFaceCss(assetsBaseUrl) {
  const base = cleanBase2(assetsBaseUrl);
  return `
@font-face {
  font-family: 'HapticPro';
  src: url('${base}/fonts/HapticPro-Regular.woff2') format('woff2'),
       url('${base}/fonts/HapticPro-Regular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'HapticPro';
  src: url('${base}/fonts/HapticPro-Extrabold.woff2') format('woff2'),
       url('${base}/fonts/HapticPro-Extrabold.ttf') format('truetype');
  font-weight: 800;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'HapticPro';
  src: url('${base}/fonts/Jali_Greek_Variable_Italic.otf') format('opentype');
  font-weight: 400;
  font-style: italic;
  font-display: swap;
}
@font-face {
  font-family: 'alteredicons';
  src: url('${base}/fonts/alteredicons.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'NotoSansSymbols-circled';
  src: url('${base}/fonts/NotoSansSymbols-circled.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
`;
}
var CARD_RENDERER_STYLES = `
.ac-card-face {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 744 / 1039;
  container-type: inline-size;
  border-radius: 4.5% / 3.22%;
  overflow: hidden;
  background: #141414;
  color: #ffffff;
  font-family: 'HapticPro', 'Helvetica Neue', Arial, sans-serif;
  line-height: 1;
  text-align: left;
  isolation: isolate;
  user-select: none;
  -webkit-font-smoothing: antialiased;
  box-sizing: border-box;
}

.ac-card-face.is-black-bleed {
  background: #000000;
}

.ac-card-face *,
.ac-card-face *::before,
.ac-card-face *::after {
  box-sizing: border-box;
}

.ac-card-color-filter {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-art-stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: 1;
  background: #1c1917;
}

.ac-card-face.is-black-bleed .ac-card-color-filter {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-art-stage {
  inset: 0.27%;
}

.ac-card-art-pan {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.ac-card-art-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ac-card-art-img.is-loading {
  opacity: 0;
}

.ac-card-art-img.is-broken,
.ac-card-set-logo.is-broken {
  visibility: hidden;
}

/* Biome badges sit UNDER the frame PNG so the frame edge masks their left border cleanly. */
.ac-card-biome-badges {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.ac-card-biome-badge {
  position: absolute;
  left: 14.75%;
  width: 25.5cqw;
  height: auto;
  transform: translate(-50%, -50%);
  filter: drop-shadow(0 0.806cqw 1.613cqw #000000);
}

.ac-card-biome-badge--f { top: 23.5%; }
.ac-card-biome-badge--m { top: 30.25%; }
.ac-card-biome-badge--o { top: 37%; }

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 3;
  pointer-events: none;
}

.ac-card-exalted-panel {
  position: absolute;
  z-index: 3;
  left: 4.8%;
  right: 4.8%;
  bottom: 6.1%;
  border-radius: 1.8cqw;
  background: rgba(34, 28, 42, 0.72);
  border: 0.24cqw solid rgba(212, 174, 134, 0.78);
  pointer-events: none;
}

.ac-card-exalted-echo-bar {
  position: absolute;
  left: 0;
  right: 22.8%;
  bottom: 0;
  border-bottom-left-radius: 1.55cqw;
  background: rgba(74, 54, 92, 0.84);
  border-top: 0.2cqw solid rgba(212, 174, 134, 0.55);
}

.ac-card-exalted-qr-box {
  position: absolute;
  z-index: 3;
  left: 84.5%;
  top: 86.75%;
  width: 21cqw;
  height: 21cqw;
  transform: translate(-50%, -50%);
  background: #ffffff;
  border-radius: 1.5cqw;
  pointer-events: none;
}

.ac-card-cost {
  position: absolute;
  z-index: 4;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.672cqw 1.344cqw #000000;
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.15%;
  top: 8.3%;
  font-size: 7.796cqw;
}

.ac-card-cost--recall {
  left: 17.3%;
  top: 12.35%;
  font-size: 6.452cqw;
}

.ac-card-cost.is-rare-diff {
  color: #f6cc64;
}

.ac-card-title {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 800;
  font-size: 4.570cqw;
  color: #ffffff;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-title,
.ac-card-face.is-permanent .ac-card-title {
  max-width: 68%;
}

.ac-card-type {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 400;
  font-size: 3.763cqw;
  color: #000000;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-type,
.ac-card-face.is-permanent .ac-card-type {
  max-width: 68%;
}

.ac-card-biomes {
  position: absolute;
  z-index: 4;
  inset: 0;
  pointer-events: none;
}

.ac-card-biome-row {
  position: absolute;
  left: 12.1%;
  transform: translate(-50%, -50%);
  font-weight: 400;
  font-size: 6.183cqw;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.672cqw 1.344cqw #000000;
}

.ac-card-biome-row--f { top: 24%; }
.ac-card-biome-row--m { top: 30.5%; }
.ac-card-biome-row--o { top: 37%; }

.ac-card-biome-row.is-rare-diff {
  color: #f6cc64;
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 4;
  left: 0;
  right: 0;
  top: 64.6%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.7cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 20%;
  width: 23.5%;
}

.ac-card-hero-slot-group--landmarks {
  left: 56.5%;
  width: 23.5%;
}

.ac-card-hero-slot-label {
  font-size: 2.419cqw;
  font-weight: 400;
  letter-spacing: 0.02em;
  color: #ffffff;
  text-transform: uppercase;
  white-space: nowrap;
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.403cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.747cqw;
  height: 2.688cqw;
  border-radius: 0.08cqw;
  background: #ffffff;
}

.ac-card-perm-reminder {
  position: absolute;
  z-index: 4;
  left: 18.2%;
  right: 7.5%;
  transform: translateY(-50%);
  font-style: italic;
  font-weight: 400;
  line-height: 1.15;
  pointer-events: none;
}

.ac-card-effects {
  position: absolute;
  z-index: 4;
  overflow: hidden;
  font-weight: 400;
  line-height: 1.2;
  pointer-events: none;
}

.ac-card-effects.is-flex {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
}

.ac-card-vpad {
  display: block;
  height: 0;
}

.ac-card-effects .ac-card-line {
  display: block;
  margin: 0 0 0.22em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-flavor {
  display: block;
}

.ac-card-flavor.is-hidden {
  display: none;
}

.ac-card-flavor-rule {
  display: block;
  width: 72%;
  height: 0.2cqw;
  margin: 0.48em 0 0.36em;
  background: currentColor;
  opacity: 0.35;
}

.ac-card-effects.is-flex .ac-card-flavor-rule {
  width: 92%;
}

.ac-card-flavor-text {
  display: block;
  font-style: italic;
  font-weight: 400;
  font-size: 0.92em;
  line-height: 1.18;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .b {
  font-weight: 800;
}

.ac-card-effects .i {
  font-style: italic;
}

.ac-card-effects .u {
  text-decoration: underline;
  text-underline-offset: 0.1em;
}

.ac-card-effects .rem {
  font-size: 0.87em;
  color: #544d46;
}

.ac-card-effects.is-dark-box .rem {
  color: rgba(255, 255, 255, 0.72);
}

.ac-card-effects .gold {
  color: #896728;
}

.ac-card-effects.is-dark-box .gold {
  color: #f6cc64;
}

.ac-card-effects .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num.rem {
  font-size: 0.905em;
}

.ac-card-qr-spacer-top {
  float: right;
  width: 0;
}

.ac-card-qr-spacer {
  float: right;
  clear: right;
  width: 21cqw;
  height: 100cqw;
}

.ac-card-echo {
  position: absolute;
  z-index: 4;
  left: 8%;
  width: 64.5%;
  top: 82%;
  bottom: 6.3%;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
  display: flex;
  align-items: center;
  color: #ffffff;
  font-weight: 400;
  line-height: 1.18;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-echo-inner {
  display: block;
  width: 100%;
}

.ac-card-echo .ac-card-line {
  display: block;
  margin: 0 0 0.18em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-echo .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-echo .b { font-weight: 800; }
.ac-card-echo .i { font-style: italic; }
.ac-card-echo .u { text-decoration: underline; text-underline-offset: 0.1em; }
.ac-card-echo .rem {
  font-size: 0.87em;
  color: rgba(255, 255, 255, 0.72);
}
.ac-card-echo .gold { color: #f6cc64; }
.ac-card-echo .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}
.ac-card-echo .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}
.ac-card-echo .num.rem {
  font-size: 0.905em;
}

.ac-card-qr {
  position: absolute;
  z-index: 4;
  left: 84.5%;
  top: calc(86.75% + 0.134cqw);
  width: 18.5cqw;
  height: 18.5cqw;
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr svg {
  display: block;
  width: 100%;
  height: 100%;
  shape-rendering: crispEdges;
}

.ac-card-qr-logo {
  position: absolute;
  z-index: 5;
  left: 84.5%;
  top: 86.75%;
  width: calc(18.5cqw * 0.22 * 1.24);
  height: calc(18.5cqw * 0.22 * 1.24);
  padding: calc(18.5cqw * 0.22 * 0.12);
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr-logo img {
  display: block;
  width: 100%;
  height: 100%;
}

.ac-card-set-logo {
  position: absolute;
  z-index: 4;
  left: 7%;
  top: 96%;
  width: 6cqw;
  height: 3.5%;
  object-fit: contain;
  transform: translate(-50%, -50%);
  filter: brightness(0) invert(1);
  pointer-events: none;
}

.ac-card-set-logo.is-custom {
  filter: none;
}

.ac-card-foot {
  position: absolute;
  z-index: 4;
  left: 52%;
  top: 95.2%;
  transform: translate(-50%, -50%);
  font-size: 2.688cqw;
  font-weight: 400;
  color: #ffffff;
  white-space: pre;
  line-height: 1;
  pointer-events: none;
}

.ac-card-face.is-bravos .ac-card-set-logo {
  top: 95.25%;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
`;
function injectCardRendererStyles(targetDocument, assetsBaseUrl) {
  const doc = targetDocument ?? (typeof document !== "undefined" ? document : void 0);
  if (!doc?.head) return;
  const existingStyle = doc.getElementById(STYLE_ELEMENT_ID);
  if (!existingStyle) {
    const style = doc.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    style.textContent = CARD_RENDERER_STYLES;
    doc.head.appendChild(style);
  } else if (existingStyle.textContent !== CARD_RENDERER_STYLES) {
    existingStyle.textContent = CARD_RENDERER_STYLES;
  }
  const fontCss = buildFontFaceCss(assetsBaseUrl);
  const existingFontStyle = doc.getElementById(FONT_STYLE_ID);
  if (!existingFontStyle) {
    const fontStyle = doc.createElement("style");
    fontStyle.id = FONT_STYLE_ID;
    fontStyle.textContent = fontCss;
    doc.head.appendChild(fontStyle);
  } else if (existingFontStyle.textContent !== fontCss) {
    existingFontStyle.textContent = fontCss;
  }
}
async function ensureCardFontsLoaded(assetsBaseUrl) {
  injectCardRendererStyles(void 0, assetsBaseUrl);
  if (typeof document === "undefined" || !("fonts" in document) || typeof document.fonts?.load !== "function") {
    return;
  }
  await Promise.allSettled([
    document.fonts.load("400 24px HapticPro"),
    document.fonts.load("800 24px HapticPro"),
    document.fonts.load("italic 400 24px HapticPro"),
    document.fonts.load("24px alteredicons"),
    document.fonts.load("24px NotoSansSymbols-circled")
  ]);
}
function resolveBlobOrUrl(source) {
  if (!source) return null;
  if (typeof source === "string") return { url: source, revoke: false };
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return { url: URL.createObjectURL(source), revoke: true };
  }
  return null;
}
function attachImgFallback(img, sources, onDone) {
  let idx = 0;
  let currentSrc = null;
  let done = false;
  const commit = (loadedSrc) => {
    if (done) return;
    done = true;
    img.classList.remove("is-loading");
    if (loadedSrc === null) {
      img.classList.add("is-broken");
    } else {
      img.classList.remove("is-broken");
    }
    onDone?.(loadedSrc);
  };
  const finish = (loadedSrc) => {
    if (done) return;
    if (loadedSrc !== null && img.naturalWidth > 0 && typeof img.decode === "function") {
      void img.decode().catch(() => void 0).finally(() => commit(loadedSrc));
      return;
    }
    commit(loadedSrc);
  };
  const tryNext = () => {
    if (idx >= sources.length) {
      finish(null);
      return;
    }
    const next = sources[idx++];
    if (!next) {
      tryNext();
      return;
    }
    currentSrc = next;
    img.src = next;
    if (img.complete && img.naturalWidth > 0) {
      finish(currentSrc);
    }
  };
  img.addEventListener("load", () => finish(currentSrc), { once: true });
  img.addEventListener("error", () => {
    if (idx < sources.length) {
      tryNext();
    } else {
      finish(null);
    }
  });
  tryNext();
}
function buildQrSvgMarkup(payload) {
  const { size, path } = qrModules(payload);
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${esc2(payload)}"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}
function biomeValue(card, key) {
  const disp = card.displayPowers?.[key];
  if (disp !== void 0 && disp !== null && disp !== "") {
    const n = Number(stripRareDiffMarker(disp));
    if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  }
  const direct = key === "forest" ? card.forestPower : key === "mountain" ? card.mountainPower : card.oceanPower;
  return Number.isFinite(direct) ? Math.max(0, Math.round(Number(direct))) : 0;
}
var BIOME_LABELS = {
  en: { forest: "Forest", mountain: "Mountain", ocean: "Ocean" },
  fr: { forest: "For\xEAt", mountain: "Montagne", ocean: "Oc\xE9an" },
  es: { forest: "Bosque", mountain: "Monta\xF1a", ocean: "Oc\xE9ano" },
  de: { forest: "Wald", mountain: "Gebirge", ocean: "Ozean" },
  it: { forest: "Foresta", mountain: "Montagna", ocean: "Oceano" }
};
var COST_LABELS = {
  en: { main: "Hand cost", recall: "Reserve cost" },
  fr: { main: "Co\xFBt de main", recall: "Co\xFBt de r\xE9serve" },
  es: { main: "Coste de mano", recall: "Coste de reserva" },
  de: { main: "Handkosten", recall: "Reservekosten" },
  it: { main: "Costo di mano", recall: "Costo di riserva" }
};
function hasAnyBiomeStat(card) {
  const type = (card.cardType?.reference ?? "").trim().toUpperCase();
  if (type === "TOKEN_MANA") return false;
  const hasExplicitPower = card.forestPower != null || card.mountainPower != null || card.oceanPower != null || card.displayPowers?.forest != null || card.displayPowers?.mountain != null || card.displayPowers?.ocean != null;
  if (hasExplicitPower) return true;
  if (type === "TOKEN") return false;
  return card.mainCost != null || card.recallCost != null;
}
function titleFontPx(text, isHero = false) {
  const len = text.length;
  if (isHero) {
    if (len >= 32) return 30;
    if (len >= 24) return 35;
    return 40;
  }
  if (len >= 34) return 26;
  if (len >= 26) return 30;
  return 34;
}
function typeFontPx(text) {
  const len = text.length;
  if (len >= 42) return 21;
  if (len >= 36) return 23;
  if (len >= 31) return 25;
  return 28;
}
var QR_CLEAR_TOP_PCT = 78.2;
var AVG_CHAR_WIDTH_EM = 0.48;
function estimateLinesHeightPct(lines, px2, startPct, wideWidthPct, flavorStr = "") {
  const wideChars = Math.max(12, Math.floor(wideWidthPct / 100 * CARD_WIDTH / (px2 * AVG_CHAR_WIDTH_EM)));
  const narrowChars = Math.max(10, Math.floor(0.64 * CARD_WIDTH / (px2 * AVG_CHAR_WIDTH_EM)));
  const lineHeightPct = px2 * 1.2 / CARD_HEIGHT * 100;
  const paraGapPct = px2 * 0.22 / CARD_HEIGHT * 100;
  let y = startPct;
  lines.forEach((line, idx) => {
    const len = line.reduce((m, p) => m + (p.kind === "text" ? p.text.length : 2), 0);
    let remaining = Math.max(1, len);
    while (remaining > 0) {
      const cap = y + lineHeightPct <= QR_CLEAR_TOP_PCT ? wideChars : narrowChars;
      remaining -= cap;
      y += lineHeightPct;
    }
    if (idx < lines.length - 1) y += paraGapPct;
  });
  if (flavorStr) {
    const fPx = px2 * 0.92;
    const fLinePct = fPx * 1.18 / CARD_HEIGHT * 100;
    const fWide = Math.max(12, Math.floor(wideWidthPct / 100 * CARD_WIDTH / (fPx * AVG_CHAR_WIDTH_EM)));
    const fNarrow = Math.max(10, Math.floor(0.64 * CARD_WIDTH / (fPx * AVG_CHAR_WIDTH_EM)));
    if (lines.length > 0) {
      y += px2 * 0.85 / CARD_HEIGHT * 100;
    }
    let remaining = flavorStr.length;
    while (remaining > 0) {
      const cap = y + fLinePct <= QR_CLEAR_TOP_PCT ? fWide : fNarrow;
      remaining -= cap;
      y += fLinePct;
    }
  }
  return y - startPct;
}
function estimateFloatVpadCqw(lines, px2, boxTop, boxBottom, wideWidthPct, flavorStr = "") {
  const boxH = Math.max(0, boxBottom - boxTop);
  const h0 = estimateLinesHeightPct(lines, px2, boxTop, wideWidthPct, flavorStr);
  if (h0 >= boxH) return 0;
  const start1 = boxTop + (boxH - h0) / 2;
  const h1 = estimateLinesHeightPct(lines, px2, start1, wideWidthPct, flavorStr);
  const padPct = Math.max(0, Math.min(boxH - h1, (boxH - h1) / 2));
  return padPct * (CARD_HEIGHT / CARD_WIDTH);
}
function permanentReminderFontPx(text) {
  const len = text.length;
  if (len >= 105) return 18;
  if (len >= 75) return 20;
  return 22;
}
function footerFontPx(text) {
  const len = text.length;
  if (len >= 60) return 16;
  if (len >= 50) return 18;
  return 20;
}
function resolveSetLogoChain(card, options, baseAssets) {
  const custom = resolveBlobOrUrl(options.setLogoSource);
  if (custom) {
    return {
      sources: [custom.url],
      isCustom: true,
      revokeUrl: custom.revoke ? custom.url : void 0
    };
  }
  const communityLogo = communitySetLogoUrl(card.set, {
    cdnUrl: options.cdnUrl,
    communityCdnUrl: options.communityCdnUrl
  });
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? "")).toUpperCase();
  const sources = [];
  if (communityLogo) sources.push(communityLogo);
  if (setRef && OFFICIAL_SET_LOGOS.has(setRef)) {
    sources.push(`${baseAssets}/logos/${setRef}.svg`);
  }
  sources.push(`${baseAssets}/logos/Altered-Swirl.svg`);
  return { sources, isCustom: Boolean(communityLogo) };
}
function renderCardElement(card, options = {}, targetDocument) {
  const doc = targetDocument ?? document;
  const assetsBase = cleanBase2(options.assetsBaseUrl);
  injectCardRendererStyles(doc, assetsBase);
  const locale = normalizeLocale(options.locale ?? card.forge?.lang);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const rareDiffs = resolveRareStatDiffs(card, options.commonCard);
  const frameType = selectFrameType(card, locale);
  const layout = FRAME_LAYOUTS[frameType];
  const frameVariant = frameVariantOf(frameType);
  const bg = normalizeBgTransform(options.bgTransform ?? card.artConfig ?? card.forge?.bgTransform);
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? "")).toUpperCase();
  const face = doc.createElement("span");
  face.className = "ac-card-face";
  if (layout.blackBleed) face.classList.add("is-black-bleed");
  if (rarity === "UNIQUE") face.classList.add("is-unique");
  if (faction === "BR") face.classList.add("is-bravos");
  if (layout.category === "hero") face.classList.add("is-hero");
  if (layout.category === "landpermanent" || layout.category === "exppermanent" || layout.category === "feat" || frameType === "tok_perm" || frameType === "tok_ne_perm") {
    face.classList.add("is-permanent");
  }
  face.dataset["reference"] = card.reference ?? "";
  face.dataset["frameType"] = frameType;
  face.dataset["locale"] = locale;
  const revokeUrls = [];
  const pendingLoads = [];
  const trackImg = (img, sources, onResolved) => {
    pendingLoads.push(
      new Promise((resolve) => {
        attachImgFallback(img, sources, (loadedSrc) => {
          onResolved?.(loadedSrc);
          resolve();
        });
      })
    );
  };
  const artStage = doc.createElement("span");
  artStage.className = "ac-card-art-stage";
  const artPan = doc.createElement("span");
  artPan.className = "ac-card-art-pan";
  const artImg = doc.createElement("img");
  artImg.className = "ac-card-art-img is-loading";
  artImg.alt = resolveLocalizedText(card.name, locale);
  artImg.crossOrigin = "anonymous";
  artImg.decoding = "async";
  if (options.eager) artImg.setAttribute("fetchpriority", "high");
  let currentBg = bg;
  let artFallbackActive = false;
  const writeBgTransform = (norm) => {
    artPan.style.transformOrigin = `${norm.x}% ${norm.y}%`;
    artPan.style.transform = `scale(${norm.zoom / 100})`;
    artImg.style.objectPosition = `${norm.flipX ? 100 - norm.x : norm.x}% ${norm.y}%`;
    artImg.style.transform = norm.flipX ? "scaleX(-1)" : "none";
  };
  const applyBgTransform = (next) => {
    currentBg = normalizeBgTransform(next);
    writeBgTransform(artFallbackActive ? DEFAULT_BG_TRANSFORM : currentBg);
  };
  applyBgTransform(bg);
  const placeholderArtUrl = `${assetsBase}/img/ALT_OFFICIAL_CARDBACK.png`;
  const overrideArt = resolveBlobOrUrl(options.illustrationSource);
  let artSources;
  if (overrideArt) {
    if (overrideArt.revoke) revokeUrls.push(overrideArt.url);
    artSources = overrideArt.url === placeholderArtUrl ? [overrideArt.url] : [overrideArt.url, placeholderArtUrl];
  } else {
    artSources = cardIllustrationSources(card, frameVariant, {
      cdnUrl: options.cdnUrl,
      communityCdnUrl: options.communityCdnUrl,
      locale
    });
    if (!artSources.includes(placeholderArtUrl)) {
      artSources.push(placeholderArtUrl);
    }
  }
  let artFilterSvg = null;
  let artFilterId = null;
  const setArtColorCorrection = (enabled) => {
    if (enabled) {
      if (!artFilterSvg) {
        artFilterId = `ac-cr-adobe-${++colorFilterSeq}`;
        artFilterSvg = createAdobeRgbFilterSvg(doc, artFilterId);
        face.insertBefore(artFilterSvg, face.firstChild);
      }
      artImg.style.filter = `url(#${artFilterId})`;
      face.dataset["artColorFix"] = "adobe-rgb";
    } else {
      artImg.style.filter = "";
      delete face.dataset["artColorFix"];
      if (artFilterSvg) {
        artFilterSvg.remove();
        artFilterSvg = null;
        artFilterId = null;
      }
    }
  };
  trackImg(artImg, artSources, (loadedSrc) => {
    const isFallback = loadedSrc === null || loadedSrc === placeholderArtUrl;
    artFallbackActive = isFallback;
    face.dataset["artStatus"] = isFallback ? "fallback" : "loaded";
    face.classList.toggle("is-art-fallback", isFallback);
    setArtColorCorrection(!isFallback && needsAdobeRgbToSrgbCorrection(loadedSrc));
    writeBgTransform(isFallback ? DEFAULT_BG_TRANSFORM : currentBg);
    options.onArtStatus?.(isFallback ? "fallback" : "loaded");
  });
  artPan.appendChild(artImg);
  artStage.appendChild(artPan);
  face.appendChild(artStage);
  const renderBiomes = layout.showBiomes && hasAnyBiomeStat(card);
  const powers = renderBiomes ? BIOME_SPECS.map((spec) => biomeValue(card, spec.key)) : [];
  if (renderBiomes) {
    const variants = biomeVariants(powers);
    const badgeLayer = doc.createElement("span");
    badgeLayer.className = "ac-card-biome-badges";
    BIOME_SPECS.forEach((spec, idx) => {
      const variant = variants[idx];
      const svgImg = doc.createElement("img");
      svgImg.className = `ac-card-biome-badge ac-card-biome-badge--${spec.row}`;
      svgImg.alt = "";
      svgImg.crossOrigin = "anonymous";
      trackImg(svgImg, [`${assetsBase}/biomes/ALT_COMPONENT_${spec.file}_${BADGE_VARIANT_FILE[variant]}.svg`]);
      badgeLayer.appendChild(svgImg);
    });
    face.appendChild(badgeLayer);
  }
  const frameImg = doc.createElement("img");
  frameImg.className = "ac-card-frame-img";
  frameImg.alt = "";
  frameImg.crossOrigin = "anonymous";
  frameImg.decoding = "sync";
  const frameSrc = `${assetsBase}/${frameAssetPath(faction, frameType)}`;
  trackImg(frameImg, [frameSrc]);
  face.appendChild(frameImg);
  if (layout.exaltedSpellPanel) {
    const panel = doc.createElement("span");
    panel.className = "ac-card-exalted-panel";
    const panelTop = Math.max(52, layout.boxTop - 0.8);
    panel.style.top = `${panelTop.toFixed(2)}%`;
    if (layout.hasEchoBox) {
      const bar = doc.createElement("span");
      bar.className = "ac-card-exalted-echo-bar";
      const panelHeightPct = Math.max(1, 93.9 - panelTop);
      bar.style.height = `${((93.9 - 82) / panelHeightPct * 100).toFixed(2)}%`;
      panel.appendChild(bar);
    }
    face.appendChild(panel);
    const qrBox = doc.createElement("span");
    qrBox.className = "ac-card-exalted-qr-box";
    face.appendChild(qrBox);
  }
  const costLabels = COST_LABELS[locale] ?? COST_LABELS.en;
  const resolvedMainCost = card.mainCost !== void 0 && card.mainCost !== null ? String(card.mainCost) : stripRareDiffMarker(card.displayCosts?.main);
  if (layout.showMainCost && resolvedMainCost !== "") {
    const mainCost = doc.createElement("span");
    mainCost.className = rareDiffs.mainCost ? "ac-card-cost ac-card-cost--main is-rare-diff" : "ac-card-cost ac-card-cost--main";
    mainCost.setAttribute("aria-label", `${costLabels.main} ${resolvedMainCost}`);
    mainCost.textContent = resolvedMainCost;
    face.appendChild(mainCost);
  }
  const resolvedRecallCost = card.recallCost !== void 0 && card.recallCost !== null ? String(card.recallCost) : stripRareDiffMarker(card.displayCosts?.recall);
  if (layout.showRecallCost && resolvedRecallCost !== "") {
    const recallCost = doc.createElement("span");
    recallCost.className = rareDiffs.recallCost ? "ac-card-cost ac-card-cost--recall is-rare-diff" : "ac-card-cost ac-card-cost--recall";
    recallCost.setAttribute("aria-label", `${costLabels.recall} ${resolvedRecallCost}`);
    recallCost.textContent = resolvedRecallCost;
    face.appendChild(recallCost);
  }
  const titleText = resolveLocalizedText(card.name, locale);
  const titleEl = doc.createElement("span");
  titleEl.className = "ac-card-title";
  titleEl.style.top = `${layout.cardNameY}%`;
  titleEl.style.fontSize = cardCqw(titleFontPx(titleText, layout.category === "hero"));
  titleEl.textContent = titleText;
  face.appendChild(titleEl);
  const typeText = typeLineOf(card, locale);
  if (typeText) {
    const typeEl = doc.createElement("span");
    typeEl.className = "ac-card-type";
    typeEl.style.top = `calc(${layout.cardTypeY}% + 0.04em)`;
    typeEl.style.fontSize = cardCqw(typeFontPx(typeText));
    typeEl.textContent = typeText;
    face.appendChild(typeEl);
  }
  if (renderBiomes) {
    const bLabels = BIOME_LABELS[locale] ?? BIOME_LABELS.en;
    const biomesWrap = doc.createElement("span");
    biomesWrap.className = "ac-card-biomes";
    biomesWrap.setAttribute("role", "list");
    BIOME_SPECS.forEach((spec, idx) => {
      const val = doc.createElement("span");
      val.className = rareDiffs[spec.key] ? `ac-card-biome-row ac-card-biome-row--${spec.row} is-rare-diff` : `ac-card-biome-row ac-card-biome-row--${spec.row}`;
      val.setAttribute("role", "listitem");
      val.setAttribute("aria-label", `${bLabels[spec.key]} ${powers[idx]}`);
      val.textContent = String(powers[idx]);
      biomesWrap.appendChild(val);
    });
    face.appendChild(biomesWrap);
  }
  if (layout.showHeroStats) {
    const stats = doc.createElement("span");
    stats.className = "ac-card-hero-stats";
    const reserveRaw = card.reserve;
    const reserveCount = typeof reserveRaw === "number" && Number.isFinite(reserveRaw) && reserveRaw > 0 ? Math.min(8, Math.round(reserveRaw)) : 2;
    const permRaw = card.permanent;
    const defaultPerm = THREE_LANDMARK_HERO_RE.test(card.reference ?? "") ? 3 : 2;
    const permanentCount = typeof permRaw === "number" && Number.isFinite(permRaw) && permRaw > 0 ? Math.min(8, Math.round(permRaw)) : defaultPerm;
    const labels = heroStatLabels(locale);
    const reserveGroup = doc.createElement("span");
    reserveGroup.className = "ac-card-hero-slot-group ac-card-hero-slot-group--reserve";
    reserveGroup.innerHTML = `<span class="ac-card-hero-slot-label">${esc2(labels.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(reserveCount)}</span>`;
    const landmarkGroup = doc.createElement("span");
    landmarkGroup.className = "ac-card-hero-slot-group ac-card-hero-slot-group--landmarks";
    landmarkGroup.innerHTML = `<span class="ac-card-hero-slot-label">${esc2(labels.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(permanentCount)}</span>`;
    stats.appendChild(reserveGroup);
    stats.appendChild(landmarkGroup);
    face.appendChild(stats);
  }
  if (layout.permanentTextY != null && layout.permanentReminderKind) {
    const remText = permanentReminderText(layout.permanentReminderKind, locale);
    const remEl = doc.createElement("span");
    remEl.className = "ac-card-perm-reminder";
    remEl.style.top = `${layout.permanentTextY}%`;
    remEl.style.color = layout.permanentTextColor ?? "#000000";
    remEl.style.fontSize = cardCqw(permanentReminderFontPx(remText));
    remEl.textContent = remText;
    face.appendChild(remEl);
  }
  let rawMainText = resolveLocalizedText(card.mainEffect, locale);
  let rawEchoText = echoText(card.echoEffect, locale);
  let commonMainText = options.commonCard ? resolveLocalizedText(options.commonCard.mainEffect, locale) : "";
  let commonEchoText = options.commonCard ? echoText(options.commonCard.echoEffect, locale) : "";
  if (layout.category === "feat") {
    if (!rawEchoText.trim()) {
      const split = splitFeatCompletedEffect(rawMainText);
      if (split.completed) {
        rawMainText = split.main;
        rawEchoText = split.completed;
      }
    }
    if (options.commonCard && !commonEchoText.trim()) {
      const cSplit = splitFeatCompletedEffect(commonMainText);
      if (cSplit.completed) {
        commonMainText = cSplit.main;
        commonEchoText = cSplit.completed;
      }
    }
  }
  if (rarity === "RARE" && options.commonCard) {
    rawMainText = highlightRareEffectDiff(commonMainText, rawMainText);
    rawEchoText = highlightRareEffectDiff(commonEchoText, rawEchoText);
  }
  const main = effectLines(rawMainText);
  const echo = effectLines(rawEchoText);
  const rawFlavor = resolveLocalizedText(card.flavorText, locale).trim();
  const allowFlavor = rawFlavor.length > 0 && layout.category !== "hero" && layout.category !== "token";
  let effectsEl = null;
  let flavorEl = null;
  let baseEffectPx = 0;
  let isFlexEffects = false;
  if (main.length > 0 || allowFlavor) {
    const mainLen = printedLength(main);
    baseEffectPx = main.length > 0 ? effectFontPx(mainLen, main.length, layout.maxEffectPx ?? 31, Boolean(layout.compactNarrow)) : Math.min(layout.maxEffectPx ?? 31, 28);
    const wideWidthPct = layout.effectsX === 7 ? 86 : 85;
    const narrowWidthPct = layout.effectsX === 7 ? 65.5 : 64.5;
    const effectiveWidthPct = layout.compactNarrow && !layout.hasEchoBox ? narrowWidthPct : wideWidthPct;
    isFlexEffects = layout.hasEchoBox || Boolean(layout.compactNarrow);
    effectsEl = doc.createElement("span");
    const isDarkBox = layout.effectsColor.trim().toUpperCase() === "#FFFFFF";
    effectsEl.className = [
      "ac-card-effects",
      isFlexEffects && "is-flex",
      isDarkBox && "is-dark-box"
    ].filter(Boolean).join(" ");
    effectsEl.style.left = `${layout.effectsX}%`;
    effectsEl.style.width = `${effectiveWidthPct}%`;
    effectsEl.style.top = `${layout.boxTop}%`;
    effectsEl.style.bottom = `${(100 - layout.boxBottom).toFixed(2)}%`;
    effectsEl.style.color = layout.effectsColor;
    effectsEl.style.fontSize = cardCqw(baseEffectPx);
    const boxHeightPct = Math.max(0, layout.boxBottom - layout.boxTop);
    const flavorFitsInitial = allowFlavor && (main.length === 0 || estimateLinesHeightPct(main, baseEffectPx, layout.boxTop, effectiveWidthPct, rawFlavor) <= boxHeightPct - 1.5);
    const flavorHtml = allowFlavor ? `<span class="ac-card-flavor${flavorFitsInitial ? "" : " is-hidden"}">${main.length > 0 ? '<span class="ac-card-flavor-rule" aria-hidden="true"></span>' : ""}<span class="ac-card-flavor-text">${esc2(rawFlavor)}</span></span>` : "";
    if (isFlexEffects) {
      effectsEl.innerHTML = linesHtml(main) + flavorHtml;
    } else {
      const topGapCqw = Math.max(0, QR_CLEAR_TOP_PCT - layout.boxTop) * (CARD_HEIGHT / CARD_WIDTH);
      const heightCss = topGapCqw > 0 ? `${topGapCqw.toFixed(2)}cqw` : "0";
      const initialVpadCqw = estimateFloatVpadCqw(
        main,
        baseEffectPx,
        layout.boxTop,
        layout.boxBottom,
        wideWidthPct,
        flavorFitsInitial ? rawFlavor : ""
      );
      const spacerHtml = `<span class="ac-card-qr-spacer-top" style="height:${heightCss}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${initialVpadCqw.toFixed(3)}cqw"></span>`;
      effectsEl.innerHTML = spacerHtml + linesHtml(main) + flavorHtml;
    }
    flavorEl = effectsEl.querySelector(".ac-card-flavor");
    face.appendChild(effectsEl);
  }
  let echoEl = null;
  let baseEchoPx = 0;
  if (layout.hasEchoBox && echo.length > 0) {
    baseEchoPx = supportFontPx(printedLength(echo), echo.length);
    echoEl = doc.createElement("span");
    echoEl.className = "ac-card-echo";
    echoEl.style.fontSize = cardCqw(baseEchoPx);
    echoEl.innerHTML = `<span class="ac-card-echo-inner">${linesHtml(echo)}</span>`;
    face.appendChild(echoEl);
  }
  const qrPayload = buildQrPayload(card.reference ?? "", rarity, options.qrNonce ?? false);
  const qrEl = doc.createElement("span");
  qrEl.className = "ac-card-qr";
  qrEl.innerHTML = buildQrSvgMarkup(qrPayload);
  face.appendChild(qrEl);
  const qrLogoWrap = doc.createElement("span");
  qrLogoWrap.className = "ac-card-qr-logo";
  qrLogoWrap.setAttribute("aria-hidden", "true");
  const swirlImg = doc.createElement("img");
  swirlImg.alt = "";
  swirlImg.crossOrigin = "anonymous";
  trackImg(swirlImg, [`${assetsBase}/logos/Altered-Swirl.svg`]);
  qrLogoWrap.appendChild(swirlImg);
  face.appendChild(qrLogoWrap);
  const skipBakedFugueLogo = layout.bakedFugueLogo && setRef === "FUGUE" && !options.setLogoSource && !card.set?.hasLogo;
  if (!skipBakedFugueLogo) {
    const logoResolved = resolveSetLogoChain(card, options, assetsBase);
    if (logoResolved.revokeUrl) revokeUrls.push(logoResolved.revokeUrl);
    const logoImg = doc.createElement("img");
    logoImg.className = "ac-card-set-logo" + (logoResolved.isCustom ? " is-custom" : "");
    logoImg.alt = card.set?.reference ?? setOfReference(card.reference ?? "");
    logoImg.crossOrigin = "anonymous";
    trackImg(logoImg, logoResolved.sources);
    face.appendChild(logoImg);
  }
  const collector = collectorNumberOf(card, locale);
  const artist = artistNameOf(card);
  const credit = options.footerCredit ?? "Altered Fan Content";
  const plainFooter = artist ? `${collector} \xB7  X ${artist} \xB7 ${credit}` : `${collector} \xB7 ${credit}`;
  const foot = doc.createElement("span");
  foot.className = "ac-card-foot";
  foot.style.fontSize = cardCqw(footerFontPx(plainFooter));
  const collSpan = doc.createElement("span");
  collSpan.className = "ac-card-collector";
  collSpan.textContent = collector;
  foot.appendChild(collSpan);
  if (artist) {
    foot.appendChild(doc.createTextNode(" \xB7  "));
    const artistSpan = doc.createElement("span");
    artistSpan.className = "ac-card-artist";
    artistSpan.innerHTML = `<span class="ac-card-pen" aria-hidden="true">${PEN_GLYPH}</span> ${esc2(artist)}`;
    foot.appendChild(artistSpan);
  }
  if (credit) {
    foot.appendChild(doc.createTextNode(" \xB7 "));
    const creditSpan = doc.createElement("span");
    creditSpan.className = "ac-card-credit";
    creditSpan.textContent = credit;
    foot.appendChild(creditSpan);
  }
  face.appendChild(foot);
  let disposed = false;
  let layingOut = false;
  let rafId = 0;
  const relayout = () => {
    if (disposed || layingOut) return;
    const faceWidth = face.clientWidth;
    if (!faceWidth) return;
    layingOut = true;
    try {
      if (effectsEl && baseEffectPx > 0) {
        const boxH = effectsEl.clientHeight;
        if (boxH > 0) {
          let curPx = baseEffectPx;
          effectsEl.style.fontSize = cardCqw(curPx);
          const minMarginPx = Math.max(1, 0.6 / 100 * faceWidth);
          const flavorMarginPx = Math.max(2, 1.1 / 100 * faceWidth);
          if (isFlexEffects) {
            if (flavorEl) flavorEl.classList.add("is-hidden");
            while (curPx > 13 && effectsEl.scrollHeight > boxH + 1) {
              curPx -= 1;
              effectsEl.style.fontSize = cardCqw(curPx);
            }
            if (flavorEl && (main.length === 0 || curPx === baseEffectPx)) {
              flavorEl.classList.remove("is-hidden");
              const flexLines = Array.from(effectsEl.querySelectorAll(".ac-card-line"));
              const firstBlock = flexLines[0] ?? flavorEl;
              const contentSpan = Math.max(0, flavorEl.offsetTop + flavorEl.offsetHeight - firstBlock.offsetTop);
              const overflows = effectsEl.scrollHeight > boxH + 1 || contentSpan > 0 && contentSpan > boxH - flavorMarginPx;
              if (overflows) {
                if (main.length === 0) {
                  while (curPx > 14 && (effectsEl.scrollHeight > boxH + 1 || flavorEl.offsetHeight > boxH - minMarginPx)) {
                    curPx -= 1;
                    effectsEl.style.fontSize = cardCqw(curPx);
                  }
                } else {
                  flavorEl.classList.add("is-hidden");
                }
              }
            }
          } else {
            const vpad = effectsEl.querySelector(".ac-card-vpad");
            const lines = Array.from(effectsEl.querySelectorAll(".ac-card-line"));
            if (vpad && (lines.length > 0 || flavorEl)) {
              const measureBlocks = (includeFlavor) => {
                const first = lines[0] ?? (includeFlavor ? flavorEl : null);
                const last = includeFlavor && flavorEl ? flavorEl : lines[lines.length - 1];
                if (!first || !last) return 0;
                return Math.max(0, last.offsetTop + last.offsetHeight - first.offsetTop);
              };
              if (flavorEl) flavorEl.classList.add("is-hidden");
              vpad.style.height = "0px";
              if (lines.length > 0) {
                while (curPx > 13 && measureBlocks(false) > boxH - minMarginPx) {
                  curPx -= 1;
                  effectsEl.style.fontSize = cardCqw(curPx);
                }
              }
              let showFlavor = false;
              if (flavorEl && (lines.length === 0 || curPx === baseEffectPx)) {
                flavorEl.classList.remove("is-hidden");
                if (lines.length === 0) {
                  while (curPx > 14 && measureBlocks(true) > boxH - minMarginPx) {
                    curPx -= 1;
                    effectsEl.style.fontSize = cardCqw(curPx);
                  }
                  showFlavor = true;
                } else if (measureBlocks(true) <= boxH - flavorMarginPx) {
                  showFlavor = true;
                } else {
                  flavorEl.classList.add("is-hidden");
                }
              }
              const centerVisible = (withFlavor) => {
                const opticalBiasPx = 0.15 / 100 * faceWidth;
                vpad.style.height = "0px";
                let prevSpan = measureBlocks(withFlavor);
                let pad = Math.max(0, Math.min(boxH - prevSpan, (boxH - prevSpan) / 2 + opticalBiasPx));
                for (let iter = 0; iter < 5; iter++) {
                  vpad.style.height = `${pad.toFixed(1)}px`;
                  const nextSpan = measureBlocks(withFlavor);
                  const target = Math.max(0, Math.min(boxH - nextSpan, (boxH - nextSpan) / 2 + opticalBiasPx));
                  if (Math.abs(target - pad) < 0.8) {
                    pad = target;
                    break;
                  }
                  if (nextSpan > boxH) {
                    pad = Math.max(0, pad / 2);
                  } else if (Math.abs(nextSpan - prevSpan) < 1) {
                    pad = target;
                  } else {
                    pad = (pad + target) / 2;
                  }
                  prevSpan = nextSpan;
                }
                vpad.style.height = `${pad.toFixed(1)}px`;
                const finalSpan = measureBlocks(withFlavor);
                if (withFlavor && lines.length > 0 && finalSpan > boxH - minMarginPx) {
                  return false;
                }
                if (pad + finalSpan > boxH) {
                  pad = Math.max(0, boxH - finalSpan);
                }
                vpad.style.height = `${(pad / faceWidth * 100).toFixed(3)}cqw`;
                return true;
              };
              if (!centerVisible(showFlavor) && flavorEl) {
                flavorEl.classList.add("is-hidden");
                centerVisible(false);
              }
            }
          }
        }
      }
      if (echoEl && baseEchoPx > 0) {
        const echoH = echoEl.clientHeight;
        if (echoH > 0) {
          let curEchoPx = baseEchoPx;
          echoEl.style.fontSize = cardCqw(curEchoPx);
          while (curEchoPx > 10 && echoEl.scrollHeight > echoH + 1) {
            curEchoPx -= 1;
            echoEl.style.fontSize = cardCqw(curEchoPx);
          }
        }
      }
    } finally {
      layingOut = false;
    }
  };
  const scheduleRelayout = () => {
    if (disposed) return;
    if (typeof requestAnimationFrame === "function") {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        relayout();
      });
    } else {
      relayout();
    }
  };
  let resizeObserver;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => scheduleRelayout());
    resizeObserver.observe(face);
  }
  if ("fonts" in doc && doc.fonts?.ready) {
    void doc.fonts.ready.then(() => scheduleRelayout());
  }
  scheduleRelayout();
  const ready = Promise.allSettled(pendingLoads).then(() => {
    relayout();
    face.dataset["ready"] = "true";
    options.onReady?.();
  });
  return {
    element: face,
    ready,
    updateBgTransform: applyBgTransform,
    relayout,
    cleanup: () => {
      disposed = true;
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      resizeObserver?.disconnect();
      resizeObserver = void 0;
      for (const u of revokeUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
        }
      }
    }
  };
}

// node_modules/html-to-image/es/util.js
function resolveUrl(url, baseUrl) {
  if (url.match(/^[a-z]+:\/\//i)) {
    return url;
  }
  if (url.match(/^\/\//)) {
    return window.location.protocol + url;
  }
  if (url.match(/^[a-z]+:/i)) {
    return url;
  }
  const doc = document.implementation.createHTMLDocument();
  const base = doc.createElement("base");
  const a = doc.createElement("a");
  doc.head.appendChild(base);
  doc.body.appendChild(a);
  if (baseUrl) {
    base.href = baseUrl;
  }
  a.href = url;
  return a.href;
}
var uuid = /* @__PURE__ */ (() => {
  let counter = 0;
  const random = () => (
    // eslint-disable-next-line no-bitwise
    `0000${(Math.random() * 36 ** 4 << 0).toString(36)}`.slice(-4)
  );
  return () => {
    counter += 1;
    return `u${random()}${counter}`;
  };
})();
function toArray(arrayLike) {
  const arr = [];
  for (let i = 0, l = arrayLike.length; i < l; i++) {
    arr.push(arrayLike[i]);
  }
  return arr;
}
var styleProps = null;
function getStyleProperties(options = {}) {
  if (styleProps) {
    return styleProps;
  }
  if (options.includeStyleProperties) {
    styleProps = options.includeStyleProperties;
    return styleProps;
  }
  styleProps = toArray(window.getComputedStyle(document.documentElement));
  return styleProps;
}
function px(node, styleProperty) {
  const win = node.ownerDocument.defaultView || window;
  const val = win.getComputedStyle(node).getPropertyValue(styleProperty);
  return val ? parseFloat(val.replace("px", "")) : 0;
}
function getNodeWidth(node) {
  const leftBorder = px(node, "border-left-width");
  const rightBorder = px(node, "border-right-width");
  return node.clientWidth + leftBorder + rightBorder;
}
function getNodeHeight(node) {
  const topBorder = px(node, "border-top-width");
  const bottomBorder = px(node, "border-bottom-width");
  return node.clientHeight + topBorder + bottomBorder;
}
function getImageSize(targetNode, options = {}) {
  const width = options.width || getNodeWidth(targetNode);
  const height = options.height || getNodeHeight(targetNode);
  return { width, height };
}
function getPixelRatio() {
  let ratio;
  let FINAL_PROCESS;
  try {
    FINAL_PROCESS = process;
  } catch (e) {
  }
  const val = FINAL_PROCESS && FINAL_PROCESS.env ? FINAL_PROCESS.env.devicePixelRatio : null;
  if (val) {
    ratio = parseInt(val, 10);
    if (Number.isNaN(ratio)) {
      ratio = 1;
    }
  }
  return ratio || window.devicePixelRatio || 1;
}
var canvasDimensionLimit = 16384;
function checkCanvasDimensions(canvas) {
  if (canvas.width > canvasDimensionLimit || canvas.height > canvasDimensionLimit) {
    if (canvas.width > canvasDimensionLimit && canvas.height > canvasDimensionLimit) {
      if (canvas.width > canvas.height) {
        canvas.height *= canvasDimensionLimit / canvas.width;
        canvas.width = canvasDimensionLimit;
      } else {
        canvas.width *= canvasDimensionLimit / canvas.height;
        canvas.height = canvasDimensionLimit;
      }
    } else if (canvas.width > canvasDimensionLimit) {
      canvas.height *= canvasDimensionLimit / canvas.width;
      canvas.width = canvasDimensionLimit;
    } else {
      canvas.width *= canvasDimensionLimit / canvas.height;
      canvas.height = canvasDimensionLimit;
    }
  }
}
function createImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      img.decode().then(() => {
        requestAnimationFrame(() => resolve(img));
      });
    };
    img.onerror = reject;
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.src = url;
  });
}
async function svgToDataURL(svg) {
  return Promise.resolve().then(() => new XMLSerializer().serializeToString(svg)).then(encodeURIComponent).then((html) => `data:image/svg+xml;charset=utf-8,${html}`);
}
async function nodeToDataURL(node, width, height) {
  const xmlns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(xmlns, "svg");
  const foreignObject = document.createElementNS(xmlns, "foreignObject");
  svg.setAttribute("width", `${width}`);
  svg.setAttribute("height", `${height}`);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  foreignObject.setAttribute("width", "100%");
  foreignObject.setAttribute("height", "100%");
  foreignObject.setAttribute("x", "0");
  foreignObject.setAttribute("y", "0");
  foreignObject.setAttribute("externalResourcesRequired", "true");
  svg.appendChild(foreignObject);
  foreignObject.appendChild(node);
  return svgToDataURL(svg);
}
var isInstanceOfElement = (node, instance) => {
  if (node instanceof instance)
    return true;
  const nodePrototype = Object.getPrototypeOf(node);
  if (nodePrototype === null)
    return false;
  return nodePrototype.constructor.name === instance.name || isInstanceOfElement(nodePrototype, instance);
};

// node_modules/html-to-image/es/clone-pseudos.js
function formatCSSText(style) {
  const content = style.getPropertyValue("content");
  return `${style.cssText} content: '${content.replace(/'|"/g, "")}';`;
}
function formatCSSProperties(style, options) {
  return getStyleProperties(options).map((name) => {
    const value = style.getPropertyValue(name);
    const priority = style.getPropertyPriority(name);
    return `${name}: ${value}${priority ? " !important" : ""};`;
  }).join(" ");
}
function getPseudoElementStyle(className, pseudo, style, options) {
  const selector = `.${className}:${pseudo}`;
  const cssText = style.cssText ? formatCSSText(style) : formatCSSProperties(style, options);
  return document.createTextNode(`${selector}{${cssText}}`);
}
function clonePseudoElement(nativeNode, clonedNode, pseudo, options) {
  const style = window.getComputedStyle(nativeNode, pseudo);
  const content = style.getPropertyValue("content");
  if (content === "" || content === "none") {
    return;
  }
  const className = uuid();
  try {
    clonedNode.className = `${clonedNode.className} ${className}`;
  } catch (err) {
    return;
  }
  const styleElement = document.createElement("style");
  styleElement.appendChild(getPseudoElementStyle(className, pseudo, style, options));
  clonedNode.appendChild(styleElement);
}
function clonePseudoElements(nativeNode, clonedNode, options) {
  clonePseudoElement(nativeNode, clonedNode, ":before", options);
  clonePseudoElement(nativeNode, clonedNode, ":after", options);
}

// node_modules/html-to-image/es/mimes.js
var WOFF = "application/font-woff";
var JPEG = "image/jpeg";
var mimes = {
  woff: WOFF,
  woff2: WOFF,
  ttf: "application/font-truetype",
  eot: "application/vnd.ms-fontobject",
  png: "image/png",
  jpg: JPEG,
  jpeg: JPEG,
  gif: "image/gif",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  webp: "image/webp"
};
function getExtension(url) {
  const match = /\.([^./]*?)$/g.exec(url);
  return match ? match[1] : "";
}
function getMimeType(url) {
  const extension = getExtension(url).toLowerCase();
  return mimes[extension] || "";
}

// node_modules/html-to-image/es/dataurl.js
function getContentFromDataUrl(dataURL) {
  return dataURL.split(/,/)[1];
}
function isDataUrl(url) {
  return url.search(/^(data:)/) !== -1;
}
function makeDataUrl(content, mimeType) {
  return `data:${mimeType};base64,${content}`;
}
async function fetchAsDataURL(url, init, process2) {
  const res = await fetch(url, init);
  if (res.status === 404) {
    throw new Error(`Resource "${res.url}" not found`);
  }
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onloadend = () => {
      try {
        resolve(process2({ res, result: reader.result }));
      } catch (error) {
        reject(error);
      }
    };
    reader.readAsDataURL(blob);
  });
}
var cache = {};
function getCacheKey(url, contentType, includeQueryParams) {
  let key = url.replace(/\?.*/, "");
  if (includeQueryParams) {
    key = url;
  }
  if (/ttf|otf|eot|woff2?/i.test(key)) {
    key = key.replace(/.*\//, "");
  }
  return contentType ? `[${contentType}]${key}` : key;
}
async function resourceToDataURL(resourceUrl, contentType, options) {
  const cacheKey = getCacheKey(resourceUrl, contentType, options.includeQueryParams);
  if (cache[cacheKey] != null) {
    return cache[cacheKey];
  }
  if (options.cacheBust) {
    resourceUrl += (/\?/.test(resourceUrl) ? "&" : "?") + (/* @__PURE__ */ new Date()).getTime();
  }
  let dataURL;
  try {
    const content = await fetchAsDataURL(resourceUrl, options.fetchRequestInit, ({ res, result }) => {
      if (!contentType) {
        contentType = res.headers.get("Content-Type") || "";
      }
      return getContentFromDataUrl(result);
    });
    dataURL = makeDataUrl(content, contentType);
  } catch (error) {
    dataURL = options.imagePlaceholder || "";
    let msg = `Failed to fetch resource: ${resourceUrl}`;
    if (error) {
      msg = typeof error === "string" ? error : error.message;
    }
    if (msg) {
      console.warn(msg);
    }
  }
  cache[cacheKey] = dataURL;
  return dataURL;
}

// node_modules/html-to-image/es/clone-node.js
async function cloneCanvasElement(canvas) {
  const dataURL = canvas.toDataURL();
  if (dataURL === "data:,") {
    return canvas.cloneNode(false);
  }
  return createImage(dataURL);
}
async function cloneVideoElement(video, options) {
  if (video.currentSrc) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = video.clientWidth;
    canvas.height = video.clientHeight;
    ctx === null || ctx === void 0 ? void 0 : ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataURL2 = canvas.toDataURL();
    return createImage(dataURL2);
  }
  const poster = video.poster;
  const contentType = getMimeType(poster);
  const dataURL = await resourceToDataURL(poster, contentType, options);
  return createImage(dataURL);
}
async function cloneIFrameElement(iframe, options) {
  var _a;
  try {
    if ((_a = iframe === null || iframe === void 0 ? void 0 : iframe.contentDocument) === null || _a === void 0 ? void 0 : _a.body) {
      return await cloneNode(iframe.contentDocument.body, options, true);
    }
  } catch (_b) {
  }
  return iframe.cloneNode(false);
}
async function cloneSingleNode(node, options) {
  if (isInstanceOfElement(node, HTMLCanvasElement)) {
    return cloneCanvasElement(node);
  }
  if (isInstanceOfElement(node, HTMLVideoElement)) {
    return cloneVideoElement(node, options);
  }
  if (isInstanceOfElement(node, HTMLIFrameElement)) {
    return cloneIFrameElement(node, options);
  }
  return node.cloneNode(isSVGElement(node));
}
var isSlotElement = (node) => node.tagName != null && node.tagName.toUpperCase() === "SLOT";
var isSVGElement = (node) => node.tagName != null && node.tagName.toUpperCase() === "SVG";
async function cloneChildren(nativeNode, clonedNode, options) {
  var _a, _b;
  if (isSVGElement(clonedNode)) {
    return clonedNode;
  }
  let children = [];
  if (isSlotElement(nativeNode) && nativeNode.assignedNodes) {
    children = toArray(nativeNode.assignedNodes());
  } else if (isInstanceOfElement(nativeNode, HTMLIFrameElement) && ((_a = nativeNode.contentDocument) === null || _a === void 0 ? void 0 : _a.body)) {
    children = toArray(nativeNode.contentDocument.body.childNodes);
  } else {
    children = toArray(((_b = nativeNode.shadowRoot) !== null && _b !== void 0 ? _b : nativeNode).childNodes);
  }
  if (children.length === 0 || isInstanceOfElement(nativeNode, HTMLVideoElement)) {
    return clonedNode;
  }
  await children.reduce((deferred, child) => deferred.then(() => cloneNode(child, options)).then((clonedChild) => {
    if (clonedChild) {
      clonedNode.appendChild(clonedChild);
    }
  }), Promise.resolve());
  return clonedNode;
}
function cloneCSSStyle(nativeNode, clonedNode, options) {
  const targetStyle = clonedNode.style;
  if (!targetStyle) {
    return;
  }
  const sourceStyle = window.getComputedStyle(nativeNode);
  if (sourceStyle.cssText) {
    targetStyle.cssText = sourceStyle.cssText;
    targetStyle.transformOrigin = sourceStyle.transformOrigin;
  } else {
    getStyleProperties(options).forEach((name) => {
      let value = sourceStyle.getPropertyValue(name);
      if (name === "font-size" && value.endsWith("px")) {
        const reducedFont = Math.floor(parseFloat(value.substring(0, value.length - 2))) - 0.1;
        value = `${reducedFont}px`;
      }
      if (isInstanceOfElement(nativeNode, HTMLIFrameElement) && name === "display" && value === "inline") {
        value = "block";
      }
      if (name === "d" && clonedNode.getAttribute("d")) {
        value = `path(${clonedNode.getAttribute("d")})`;
      }
      targetStyle.setProperty(name, value, sourceStyle.getPropertyPriority(name));
    });
  }
}
function cloneInputValue(nativeNode, clonedNode) {
  if (isInstanceOfElement(nativeNode, HTMLTextAreaElement)) {
    clonedNode.innerHTML = nativeNode.value;
  }
  if (isInstanceOfElement(nativeNode, HTMLInputElement)) {
    clonedNode.setAttribute("value", nativeNode.value);
  }
}
function cloneSelectValue(nativeNode, clonedNode) {
  if (isInstanceOfElement(nativeNode, HTMLSelectElement)) {
    const clonedSelect = clonedNode;
    const selectedOption = Array.from(clonedSelect.children).find((child) => nativeNode.value === child.getAttribute("value"));
    if (selectedOption) {
      selectedOption.setAttribute("selected", "");
    }
  }
}
function decorate(nativeNode, clonedNode, options) {
  if (isInstanceOfElement(clonedNode, Element)) {
    cloneCSSStyle(nativeNode, clonedNode, options);
    clonePseudoElements(nativeNode, clonedNode, options);
    cloneInputValue(nativeNode, clonedNode);
    cloneSelectValue(nativeNode, clonedNode);
  }
  return clonedNode;
}
async function ensureSVGSymbols(clone, options) {
  const uses = clone.querySelectorAll ? clone.querySelectorAll("use") : [];
  if (uses.length === 0) {
    return clone;
  }
  const processedDefs = {};
  for (let i = 0; i < uses.length; i++) {
    const use = uses[i];
    const id = use.getAttribute("xlink:href");
    if (id) {
      const exist = clone.querySelector(id);
      const definition = document.querySelector(id);
      if (!exist && definition && !processedDefs[id]) {
        processedDefs[id] = await cloneNode(definition, options, true);
      }
    }
  }
  const nodes = Object.values(processedDefs);
  if (nodes.length) {
    const ns = "http://www.w3.org/1999/xhtml";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("xmlns", ns);
    svg.style.position = "absolute";
    svg.style.width = "0";
    svg.style.height = "0";
    svg.style.overflow = "hidden";
    svg.style.display = "none";
    const defs = document.createElementNS(ns, "defs");
    svg.appendChild(defs);
    for (let i = 0; i < nodes.length; i++) {
      defs.appendChild(nodes[i]);
    }
    clone.appendChild(svg);
  }
  return clone;
}
async function cloneNode(node, options, isRoot) {
  if (!isRoot && options.filter && !options.filter(node)) {
    return null;
  }
  return Promise.resolve(node).then((clonedNode) => cloneSingleNode(clonedNode, options)).then((clonedNode) => cloneChildren(node, clonedNode, options)).then((clonedNode) => decorate(node, clonedNode, options)).then((clonedNode) => ensureSVGSymbols(clonedNode, options));
}

// node_modules/html-to-image/es/embed-resources.js
var URL_REGEX = /url\((['"]?)([^'"]+?)\1\)/g;
var URL_WITH_FORMAT_REGEX = /url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g;
var FONT_SRC_REGEX = /src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;
function toRegex(url) {
  const escaped = url.replace(/([.*+?^${}()|\[\]\/\\])/g, "\\$1");
  return new RegExp(`(url\\(['"]?)(${escaped})(['"]?\\))`, "g");
}
function parseURLs(cssText) {
  const urls = [];
  cssText.replace(URL_REGEX, (raw, quotation, url) => {
    urls.push(url);
    return raw;
  });
  return urls.filter((url) => !isDataUrl(url));
}
async function embed(cssText, resourceURL, baseURL, options, getContentFromUrl) {
  try {
    const resolvedURL = baseURL ? resolveUrl(resourceURL, baseURL) : resourceURL;
    const contentType = getMimeType(resourceURL);
    let dataURL;
    if (getContentFromUrl) {
      const content = await getContentFromUrl(resolvedURL);
      dataURL = makeDataUrl(content, contentType);
    } else {
      dataURL = await resourceToDataURL(resolvedURL, contentType, options);
    }
    return cssText.replace(toRegex(resourceURL), `$1${dataURL}$3`);
  } catch (error) {
  }
  return cssText;
}
function filterPreferredFontFormat(str, { preferredFontFormat }) {
  return !preferredFontFormat ? str : str.replace(FONT_SRC_REGEX, (match) => {
    while (true) {
      const [src, , format] = URL_WITH_FORMAT_REGEX.exec(match) || [];
      if (!format) {
        return "";
      }
      if (format === preferredFontFormat) {
        return `src: ${src};`;
      }
    }
  });
}
function shouldEmbed(url) {
  return url.search(URL_REGEX) !== -1;
}
async function embedResources(cssText, baseUrl, options) {
  if (!shouldEmbed(cssText)) {
    return cssText;
  }
  const filteredCSSText = filterPreferredFontFormat(cssText, options);
  const urls = parseURLs(filteredCSSText);
  return urls.reduce((deferred, url) => deferred.then((css) => embed(css, url, baseUrl, options)), Promise.resolve(filteredCSSText));
}

// node_modules/html-to-image/es/embed-images.js
async function embedProp(propName, node, options) {
  var _a;
  const propValue = (_a = node.style) === null || _a === void 0 ? void 0 : _a.getPropertyValue(propName);
  if (propValue) {
    const cssString = await embedResources(propValue, null, options);
    node.style.setProperty(propName, cssString, node.style.getPropertyPriority(propName));
    return true;
  }
  return false;
}
async function embedBackground(clonedNode, options) {
  ;
  await embedProp("background", clonedNode, options) || await embedProp("background-image", clonedNode, options);
  await embedProp("mask", clonedNode, options) || await embedProp("-webkit-mask", clonedNode, options) || await embedProp("mask-image", clonedNode, options) || await embedProp("-webkit-mask-image", clonedNode, options);
}
async function embedImageNode(clonedNode, options) {
  const isImageElement = isInstanceOfElement(clonedNode, HTMLImageElement);
  if (!(isImageElement && !isDataUrl(clonedNode.src)) && !(isInstanceOfElement(clonedNode, SVGImageElement) && !isDataUrl(clonedNode.href.baseVal))) {
    return;
  }
  const url = isImageElement ? clonedNode.src : clonedNode.href.baseVal;
  const dataURL = await resourceToDataURL(url, getMimeType(url), options);
  await new Promise((resolve, reject) => {
    clonedNode.onload = resolve;
    clonedNode.onerror = options.onImageErrorHandler ? (...attributes) => {
      try {
        resolve(options.onImageErrorHandler(...attributes));
      } catch (error) {
        reject(error);
      }
    } : reject;
    const image = clonedNode;
    if (image.decode) {
      image.decode = resolve;
    }
    if (image.loading === "lazy") {
      image.loading = "eager";
    }
    if (isImageElement) {
      clonedNode.srcset = "";
      clonedNode.src = dataURL;
    } else {
      clonedNode.href.baseVal = dataURL;
    }
  });
}
async function embedChildren(clonedNode, options) {
  const children = toArray(clonedNode.childNodes);
  const deferreds = children.map((child) => embedImages(child, options));
  await Promise.all(deferreds).then(() => clonedNode);
}
async function embedImages(clonedNode, options) {
  if (isInstanceOfElement(clonedNode, Element)) {
    await embedBackground(clonedNode, options);
    await embedImageNode(clonedNode, options);
    await embedChildren(clonedNode, options);
  }
}

// node_modules/html-to-image/es/apply-style.js
function applyStyle(node, options) {
  const { style } = node;
  if (options.backgroundColor) {
    style.backgroundColor = options.backgroundColor;
  }
  if (options.width) {
    style.width = `${options.width}px`;
  }
  if (options.height) {
    style.height = `${options.height}px`;
  }
  const manual = options.style;
  if (manual != null) {
    Object.keys(manual).forEach((key) => {
      style[key] = manual[key];
    });
  }
  return node;
}

// node_modules/html-to-image/es/embed-webfonts.js
var cssFetchCache = {};
async function fetchCSS(url) {
  let cache2 = cssFetchCache[url];
  if (cache2 != null) {
    return cache2;
  }
  const res = await fetch(url);
  const cssText = await res.text();
  cache2 = { url, cssText };
  cssFetchCache[url] = cache2;
  return cache2;
}
async function embedFonts(data, options) {
  let cssText = data.cssText;
  const regexUrl = /url\(["']?([^"')]+)["']?\)/g;
  const fontLocs = cssText.match(/url\([^)]+\)/g) || [];
  const loadFonts = fontLocs.map(async (loc) => {
    let url = loc.replace(regexUrl, "$1");
    if (!url.startsWith("https://")) {
      url = new URL(url, data.url).href;
    }
    return fetchAsDataURL(url, options.fetchRequestInit, ({ result }) => {
      cssText = cssText.replace(loc, `url(${result})`);
      return [loc, result];
    });
  });
  return Promise.all(loadFonts).then(() => cssText);
}
function parseCSS(source) {
  if (source == null) {
    return [];
  }
  const result = [];
  const commentsRegex = /(\/\*[\s\S]*?\*\/)/gi;
  let cssText = source.replace(commentsRegex, "");
  const keyframesRegex = new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})", "gi");
  while (true) {
    const matches = keyframesRegex.exec(cssText);
    if (matches === null) {
      break;
    }
    result.push(matches[0]);
  }
  cssText = cssText.replace(keyframesRegex, "");
  const importRegex = /@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi;
  const combinedCSSRegex = "((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})";
  const unifiedRegex = new RegExp(combinedCSSRegex, "gi");
  while (true) {
    let matches = importRegex.exec(cssText);
    if (matches === null) {
      matches = unifiedRegex.exec(cssText);
      if (matches === null) {
        break;
      } else {
        importRegex.lastIndex = unifiedRegex.lastIndex;
      }
    } else {
      unifiedRegex.lastIndex = importRegex.lastIndex;
    }
    result.push(matches[0]);
  }
  return result;
}
async function getCSSRules(styleSheets, options) {
  const ret = [];
  const deferreds = [];
  styleSheets.forEach((sheet) => {
    if ("cssRules" in sheet) {
      try {
        toArray(sheet.cssRules || []).forEach((item, index) => {
          if (item.type === CSSRule.IMPORT_RULE) {
            let importIndex = index + 1;
            const url = item.href;
            const deferred = fetchCSS(url).then((metadata) => embedFonts(metadata, options)).then((cssText) => parseCSS(cssText).forEach((rule) => {
              try {
                sheet.insertRule(rule, rule.startsWith("@import") ? importIndex += 1 : sheet.cssRules.length);
              } catch (error) {
                console.error("Error inserting rule from remote css", {
                  rule,
                  error
                });
              }
            })).catch((e) => {
              console.error("Error loading remote css", e.toString());
            });
            deferreds.push(deferred);
          }
        });
      } catch (e) {
        const inline = styleSheets.find((a) => a.href == null) || document.styleSheets[0];
        if (sheet.href != null) {
          deferreds.push(fetchCSS(sheet.href).then((metadata) => embedFonts(metadata, options)).then((cssText) => parseCSS(cssText).forEach((rule) => {
            inline.insertRule(rule, inline.cssRules.length);
          })).catch((err) => {
            console.error("Error loading remote stylesheet", err);
          }));
        }
        console.error("Error inlining remote css file", e);
      }
    }
  });
  return Promise.all(deferreds).then(() => {
    styleSheets.forEach((sheet) => {
      if ("cssRules" in sheet) {
        try {
          toArray(sheet.cssRules || []).forEach((item) => {
            ret.push(item);
          });
        } catch (e) {
          console.error(`Error while reading CSS rules from ${sheet.href}`, e);
        }
      }
    });
    return ret;
  });
}
function getWebFontRules(cssRules) {
  return cssRules.filter((rule) => rule.type === CSSRule.FONT_FACE_RULE).filter((rule) => shouldEmbed(rule.style.getPropertyValue("src")));
}
async function parseWebFontRules(node, options) {
  if (node.ownerDocument == null) {
    throw new Error("Provided element is not within a Document");
  }
  const styleSheets = toArray(node.ownerDocument.styleSheets);
  const cssRules = await getCSSRules(styleSheets, options);
  return getWebFontRules(cssRules);
}
function normalizeFontFamily(font) {
  return font.trim().replace(/["']/g, "");
}
function getUsedFonts(node) {
  const fonts = /* @__PURE__ */ new Set();
  function traverse(node2) {
    const fontFamily = node2.style.fontFamily || getComputedStyle(node2).fontFamily;
    fontFamily.split(",").forEach((font) => {
      fonts.add(normalizeFontFamily(font));
    });
    Array.from(node2.children).forEach((child) => {
      if (child instanceof HTMLElement) {
        traverse(child);
      }
    });
  }
  traverse(node);
  return fonts;
}
async function getWebFontCSS(node, options) {
  const rules = await parseWebFontRules(node, options);
  const usedFonts = getUsedFonts(node);
  const cssTexts = await Promise.all(rules.filter((rule) => usedFonts.has(normalizeFontFamily(rule.style.fontFamily))).map((rule) => {
    const baseUrl = rule.parentStyleSheet ? rule.parentStyleSheet.href : null;
    return embedResources(rule.cssText, baseUrl, options);
  }));
  return cssTexts.join("\n");
}
async function embedWebFonts(clonedNode, options) {
  const cssText = options.fontEmbedCSS != null ? options.fontEmbedCSS : options.skipFonts ? null : await getWebFontCSS(clonedNode, options);
  if (cssText) {
    const styleNode = document.createElement("style");
    const sytleContent = document.createTextNode(cssText);
    styleNode.appendChild(sytleContent);
    if (clonedNode.firstChild) {
      clonedNode.insertBefore(styleNode, clonedNode.firstChild);
    } else {
      clonedNode.appendChild(styleNode);
    }
  }
}

// node_modules/html-to-image/es/index.js
async function toSvg(node, options = {}) {
  const { width, height } = getImageSize(node, options);
  const clonedNode = await cloneNode(node, options, true);
  await embedWebFonts(clonedNode, options);
  await embedImages(clonedNode, options);
  applyStyle(clonedNode, options);
  const datauri = await nodeToDataURL(clonedNode, width, height);
  return datauri;
}
async function toCanvas(node, options = {}) {
  const { width, height } = getImageSize(node, options);
  const svg = await toSvg(node, options);
  const img = await createImage(svg);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const ratio = options.pixelRatio || getPixelRatio();
  const canvasWidth = options.canvasWidth || width;
  const canvasHeight = options.canvasHeight || height;
  canvas.width = canvasWidth * ratio;
  canvas.height = canvasHeight * ratio;
  if (!options.skipAutoScale) {
    checkCanvasDimensions(canvas);
  }
  canvas.style.width = `${canvasWidth}`;
  canvas.style.height = `${canvasHeight}`;
  if (options.backgroundColor) {
    context.fillStyle = options.backgroundColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// src/export.ts
var HERO_PORTRAIT_WIDTH = 640;
var HERO_PORTRAIT_HEIGHT = 227;
var ALL_EXPORT_LOCALES = ["en", "fr", "es", "de", "it"];
var fontCssCache = /* @__PURE__ */ new Map();
function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 32768;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
async function inlineFontDataUrl(url, mime = "font/woff2") {
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return `data:${mime};base64,${bytesToBase64(new Uint8Array(buf))}`;
  } catch {
    return null;
  }
}
function buildEmbeddedFontCss(assetsBaseUrl = "/assets/card-renderer") {
  const base = assetsBaseUrl.replace(/\/+$/, "");
  const existing = fontCssCache.get(base);
  if (existing) return existing;
  const promise = (async () => {
    const [reg, bold, italic, icons, sym] = await Promise.all([
      inlineFontDataUrl(`${base}/fonts/HapticPro-Regular.woff2`, "font/woff2"),
      inlineFontDataUrl(`${base}/fonts/HapticPro-Extrabold.woff2`, "font/woff2"),
      inlineFontDataUrl(`${base}/fonts/Jali_Greek_Variable_Italic.otf`, "font/otf"),
      inlineFontDataUrl(`${base}/fonts/alteredicons.woff2`, "font/woff2"),
      inlineFontDataUrl(`${base}/fonts/NotoSansSymbols-circled.woff2`, "font/woff2")
    ]);
    if (!reg && !bold && !italic && !icons && !sym) {
      return buildFontFaceCss(base);
    }
    const rules = [];
    if (reg) {
      rules.push(`@font-face{font-family:'HapticPro';src:url('${reg}') format('woff2');font-weight:400;font-style:normal;}`);
    }
    if (bold) {
      rules.push(`@font-face{font-family:'HapticPro';src:url('${bold}') format('woff2');font-weight:800;font-style:normal;}`);
    }
    if (italic) {
      rules.push(`@font-face{font-family:'HapticPro';src:url('${italic}') format('opentype');font-weight:400;font-style:italic;}`);
    }
    if (icons) {
      rules.push(`@font-face{font-family:'alteredicons';src:url('${icons}') format('woff2');font-weight:normal;font-style:normal;}`);
    }
    if (sym) {
      rules.push(`@font-face{font-family:'NotoSansSymbols-circled';src:url('${sym}') format('woff2');font-weight:normal;font-style:normal;}`);
    }
    return rules.join("\n");
  })();
  fontCssCache.set(base, promise);
  return promise;
}
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}
var ADOBE_LINEAR_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  ADOBE_LINEAR_LUT[i] = Math.pow(i / 255, 563 / 256);
}
function linearToSrgbByte(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  const s = v <= 31308e-7 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}
function convertCanvasAdobeRgbToSrgb(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const r = ADOBE_LINEAR_LUT[d[i]];
    const g = ADOBE_LINEAR_LUT[d[i + 1]];
    const b = ADOBE_LINEAR_LUT[d[i + 2]];
    d[i] = linearToSrgbByte(1.3983 * r - 0.3983 * g);
    d[i + 1] = linearToSrgbByte(g);
    d[i + 2] = linearToSrgbByte(-0.0429 * g + 1.0429 * b);
  }
  ctx.putImageData(imgData, 0, 0);
}
function inferAdobeRgbSourceForBlob(card, source) {
  if (typeof File !== "undefined" && source instanceof File) return false;
  const ref = (card.reference ?? "").trim();
  if (!ref || isFanReference(ref) || card.hasCommunityImages) return false;
  const set = (card.set?.reference || setOfReference(ref)).trim();
  if (!isAdobeRgbCdnSet(set)) return false;
  const mime = (source.type ?? "").toLowerCase();
  return mime === "" || mime === "image/webp";
}
async function resolveArtworkImage(card, options, assetsBase) {
  const source = options.illustrationSource;
  if (source) {
    if (typeof source === "string") {
      const adobeRgbSource = typeof options.adobeRgbSource === "boolean" ? options.adobeRgbSource : needsAdobeRgbToSrgbCorrection(source);
      return {
        img: await loadImage(source),
        cleanup: () => {
        },
        adobeRgbSource
      };
    }
    const blobUrl = URL.createObjectURL(source);
    try {
      const img = await loadImage(blobUrl);
      const adobeRgbSource = typeof options.adobeRgbSource === "boolean" ? options.adobeRgbSource : inferAdobeRgbSourceForBlob(card, source);
      return { img, cleanup: () => URL.revokeObjectURL(blobUrl), adobeRgbSource };
    } catch (err) {
      URL.revokeObjectURL(blobUrl);
      throw err;
    }
  }
  const locale = normalizeLocale(options.locale ?? card.forge?.lang);
  const variant = frameVariantOf(selectFrameType(card, locale));
  const sources = [
    ...cardIllustrationSources(card, variant, {
      cdnUrl: options.cdnUrl,
      communityCdnUrl: options.communityCdnUrl,
      locale
    }),
    `${assetsBase}/img/ALT_OFFICIAL_CARDBACK.png`
  ];
  for (const url of sources) {
    try {
      const img = await loadImage(url);
      const adobeRgbSource = typeof options.adobeRgbSource === "boolean" ? options.adobeRgbSource : needsAdobeRgbToSrgbCorrection(url);
      return {
        img,
        cleanup: () => {
        },
        adobeRgbSource
      };
    } catch {
    }
  }
  throw new Error(`No illustration could be loaded for ${card.reference}`);
}
function drawTransformedArtwork(img, transform, width = CARD_WIDTH, height = CARD_HEIGHT) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  const iw = img.naturalWidth || img.width || width;
  const ih = img.naturalHeight || img.height || height;
  const scale = Math.max(width / iw, height / ih) * (transform.zoom / 100);
  const dw = iw * scale;
  const dh = ih * scale;
  const ox = transform.x / 100;
  const oy = transform.y / 100;
  const dy = (height - dh) * oy;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);
  if (transform.flipX) {
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    const dx = (width - dw) * (1 - ox);
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  } else {
    const dx = (width - dw) * ox;
    ctx.drawImage(img, dx, dy, dw, dh);
  }
  return canvas;
}
function extractHeroPortraitCanvas(artworkCanvas) {
  const heroCanvas = document.createElement("canvas");
  heroCanvas.width = HERO_PORTRAIT_WIDTH;
  heroCanvas.height = HERO_PORTRAIT_HEIGHT;
  const ctx = heroCanvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  const sw = artworkCanvas.width;
  const sh = Math.round(sw * HERO_PORTRAIT_HEIGHT / HERO_PORTRAIT_WIDTH);
  const sy = Math.round(artworkCanvas.height * 0.21);
  ctx.drawImage(artworkCanvas, 0, sy, sw, sh, 0, 0, HERO_PORTRAIT_WIDTH, HERO_PORTRAIT_HEIGHT);
  return heroCanvas;
}
function canvasToBlob2(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Canvas export returned null for ${type}`));
      },
      type,
      quality
    );
  });
}
function nextFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}
async function prepareExportArtwork(card, options, assetsBase) {
  const bg = normalizeBgTransform(options.bgTransform ?? card.artConfig ?? card.forge?.bgTransform);
  const assetQuality = options.assetWebpQuality ?? 0.92;
  const { img, cleanup: cleanupArt, adobeRgbSource } = await resolveArtworkImage(card, options, assetsBase);
  let assetCanvas;
  let assetDataUrl;
  try {
    assetCanvas = drawTransformedArtwork(img, bg, CARD_WIDTH, CARD_HEIGHT);
    if (adobeRgbSource) {
      convertCanvasAdobeRgbToSrgb(assetCanvas);
    }
    assetDataUrl = assetCanvas.toDataURL("image/png");
  } finally {
    cleanupArt();
  }
  const assetWebp = await canvasToBlob2(assetCanvas, "image/webp", assetQuality);
  let heroWebp;
  if ((card.cardType?.reference ?? "").trim().toUpperCase() === "HERO") {
    const heroCanvas = extractHeroPortraitCanvas(assetCanvas);
    heroWebp = await canvasToBlob2(heroCanvas, "image/webp", assetQuality);
  }
  return { assetDataUrl, assetWebp, ...heroWebp ? { heroWebp } : {} };
}
async function renderLocaleCardBlobs(card, locale, assetDataUrl, fontEmbedCSS, assetsBase, options) {
  const frameType = selectFrameType(card, locale);
  const blackBleed = FRAME_LAYOUTS[frameType].blackBleed;
  const sdQuality = options.sdWebpQuality ?? 0.9;
  const hdQuality = options.hdJpgQuality ?? 0.95;
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${CARD_WIDTH}px;height:${CARD_HEIGHT}px;overflow:hidden;pointer-events:none;z-index:-1;`;
  const inlineStyle = document.createElement("style");
  inlineStyle.textContent = CARD_RENDERER_STYLES;
  host.appendChild(inlineStyle);
  const handle = renderCardElement(card, {
    ...options,
    locale,
    assetsBaseUrl: assetsBase,
    illustrationSource: assetDataUrl,
    bgTransform: { zoom: 100, x: 50, y: 50, flipX: false },
    qrNonce: options.qrNonce ?? false
  });
  handle.element.style.width = `${CARD_WIDTH}px`;
  handle.element.style.height = `${CARD_HEIGHT}px`;
  host.appendChild(handle.element);
  document.body.appendChild(host);
  try {
    await handle.ready;
    if ("fonts" in document && document.fonts?.ready) {
      await document.fonts.ready;
    }
    handle.relayout();
    await nextFrame();
    handle.relayout();
    await nextFrame();
    const renderedCanvas = await toCanvas(handle.element, {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      pixelRatio: 1,
      fontEmbedCSS,
      cacheBust: false
    });
    const sdWebp = await canvasToBlob2(renderedCanvas, "image/webp", sdQuality);
    const jpgCanvas = document.createElement("canvas");
    jpgCanvas.width = CARD_WIDTH;
    jpgCanvas.height = CARD_HEIGHT;
    const jctx = jpgCanvas.getContext("2d");
    if (!jctx) throw new Error("2D canvas context unavailable");
    jctx.fillStyle = blackBleed ? "#000000" : "#ffffff";
    jctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    jctx.drawImage(renderedCanvas, 0, 0, CARD_WIDTH, CARD_HEIGHT);
    const hdJpg = await canvasToBlob2(jpgCanvas, "image/jpeg", hdQuality);
    return { sdWebp, hdJpg };
  } finally {
    handle.cleanup();
    host.remove();
  }
}
async function exportCardImages(card, options = {}) {
  const assetsBase = (options.assetsBaseUrl ?? "/assets/card-renderer").replace(/\/+$/, "");
  const locale = normalizeLocale(options.locale ?? card.forge?.lang);
  await ensureCardFontsLoaded(assetsBase);
  const fontEmbedCSS = await buildEmbeddedFontCss(assetsBase);
  const { assetDataUrl, assetWebp, heroWebp } = await prepareExportArtwork(card, { ...options, locale }, assetsBase);
  const { sdWebp, hdJpg } = await renderLocaleCardBlobs(card, locale, assetDataUrl, fontEmbedCSS, assetsBase, options);
  return {
    sdWebp,
    hdJpg,
    assetWebp,
    ...heroWebp ? { heroWebp } : {}
  };
}
async function exportCardLocales(card, options = {}) {
  const assetsBase = (options.assetsBaseUrl ?? "/assets/card-renderer").replace(/\/+$/, "");
  const locales = options.locales?.length ? options.locales : ALL_EXPORT_LOCALES;
  await ensureCardFontsLoaded(assetsBase);
  const fontEmbedCSS = await buildEmbeddedFontCss(assetsBase);
  const { assetDataUrl, assetWebp, heroWebp } = await prepareExportArtwork(
    card,
    { ...options, locale: locales[0] },
    assetsBase
  );
  const sd = {};
  const hd = {};
  for (const locale of locales) {
    const { sdWebp, hdJpg } = await renderLocaleCardBlobs(card, locale, assetDataUrl, fontEmbedCSS, assetsBase, options);
    sd[locale] = sdWebp;
    hd[locale] = hdJpg;
  }
  return {
    sd,
    hd,
    assetWebp,
    ...heroWebp ? { heroWebp } : {}
  };
}

// src/api-adapter.ts
var DEFAULT_ART_CONFIG = DEFAULT_BG_TRANSFORM;
function pickCanonicalCommon(prints, targetPrint) {
  const commons = (prints ?? []).filter((p) => p && p.rarityReference === "C");
  if (commons.length === 0) return null;
  const targetSet = targetPrint?.setReference ?? "";
  if (targetSet) {
    const sameSet = commons.find((c) => c.setReference === targetSet && c.productReference === "B" && !c.reprintOf) ?? commons.find((c) => c.setReference === targetSet);
    if (sameSet) return sameSet;
  }
  return commons.find((c) => c.productReference === "B" && !c.reprintOf) ?? commons[0] ?? null;
}
function toCardRenderDataFromApi(card, refs, setObj, artConfig) {
  const family = card?.family ?? {};
  const print = card?.print;
  const cardTypeEntry = (refs?.cardTypes ?? []).find((t) => t.reference === family.cardTypeReference);
  const subTypeMap = new Map((refs?.cardSubTypes ?? []).map((s) => [s.reference, s]));
  const artistName = card?.artist?.nickName ?? "";
  return {
    reference: print?.reference ?? "",
    name: family.name ?? {},
    faction: { code: print?.factionReference ?? "" },
    cardType: {
      reference: family.cardTypeReference ?? "",
      ...cardTypeEntry?.name ? { name: cardTypeEntry.name } : {}
    },
    cardSubTypes: (family.subTypes ?? []).map((s) => {
      const sub = subTypeMap.get(s);
      return sub?.name ? { reference: s, name: sub.name } : { reference: s };
    }),
    cardRarity: { reference: print?.rarityReference ?? "C" },
    mainCost: print?.mainCost ?? null,
    recallCost: print?.recallCost ?? null,
    forestPower: print?.forestPower ?? null,
    mountainPower: print?.mountainPower ?? null,
    oceanPower: print?.oceanPower ?? null,
    reserve: print?.reserve ?? null,
    permanent: print?.permanent ?? null,
    mainEffect: card?.mainEffect ?? {},
    echoEffect: card?.echoEffect ?? {},
    flavorText: family.flavorText ?? {},
    collectorNumberFormatted: print?.collectorNumberFormatted ?? null,
    artists: artistName ? [{ name: artistName }] : [],
    hasCommunityImages: print?.hasCommunityImages,
    imageVersion: print?.imageVersion,
    artConfig: artConfig ?? print?.artConfig ?? null,
    set: setObj ? {
      reference: setObj.reference,
      name: setObj.name,
      hasLogo: setObj.hasLogo,
      logoVersion: setObj.logoVersion,
      logoExtension: setObj.logoExtension ?? void 0
    } : { reference: print?.setReference ?? "" }
  };
}

// src/web-component.ts
var DEFAULT_CARDS_API = "https://cards.alteredcore.org";
var DEFAULT_ASSETS_BASE2 = "/assets/card-renderer";
var BATCH_DELAY_MS = 16;
var cardCache = /* @__PURE__ */ new Map();
var batchQueues = /* @__PURE__ */ new Map();
var batchTimers = /* @__PURE__ */ new Map();
function readGlobalConfig() {
  if (typeof window === "undefined") return {};
  const ac = window.AC_CDN_CONFIG;
  const rc = window.ALTERED_RENDER_CONFIG;
  return {
    ...ac?.cdnUrl ? { cdnUrl: ac.cdnUrl } : {},
    ...ac?.communityCdnUrl ? { communityCdnUrl: ac.communityCdnUrl } : {},
    ...ac?.cardsApiUrl ? { cardsApiUrl: ac.cardsApiUrl } : {},
    ...rc
  };
}
function cleanBase3(url, fallback) {
  return (url && url.trim() ? url : fallback).replace(/\/+$/, "");
}
function extractBatchItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const obj = payload;
    if (Array.isArray(obj["cards"])) return obj["cards"];
    if (Array.isArray(obj["items"])) return obj["items"];
    if (Array.isArray(obj["hydra:member"])) return obj["hydra:member"];
    const values = Object.values(obj).filter(
      (v) => Boolean(v && typeof v === "object" && "reference" in v)
    );
    if (values.length > 0) return values;
  }
  return [];
}
async function fetchSingleCard(apiBase, ref, locale) {
  const encoded = encodeURIComponent(ref);
  const candidates = [
    `${apiBase}/api/cards/reference/${encoded}?locale=${locale}`,
    `${apiBase}/api/cards?reference=${encoded}&locale=${locale}`
  ];
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) continue;
      const json = await res.json();
      if (json && typeof json === "object" && "reference" in json) {
        return json;
      }
      const list = extractBatchItems(json);
      const exact = list.find((c) => c.reference === ref) ?? list[0];
      if (exact) return exact;
    } catch {
    }
  }
  return null;
}
async function flushBatchQueue(queueKey, apiBase, locale) {
  batchTimers.delete(queueKey);
  const items = batchQueues.get(queueKey) ?? [];
  batchQueues.delete(queueKey);
  if (items.length === 0) return;
  const uniqueRefs = [...new Set(items.map((i) => i.ref))];
  const resolvedMap = /* @__PURE__ */ new Map();
  try {
    const res = await fetch(`${apiBase}/api/cards/batch?locale=${locale}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify({ references: uniqueRefs })
    });
    if (res.ok) {
      const json = await res.json();
      for (const card of extractBatchItems(json)) {
        if (card?.reference) resolvedMap.set(card.reference, card);
      }
    }
  } catch {
  }
  const missingRefs = uniqueRefs.filter((r) => !resolvedMap.has(r));
  if (missingRefs.length > 0) {
    await Promise.all(
      missingRefs.map(async (ref) => {
        resolvedMap.set(ref, await fetchSingleCard(apiBase, ref, locale));
      })
    );
  }
  for (const item of items) {
    item.resolve(resolvedMap.get(item.ref) ?? null);
  }
}
function fetchCardBatched(ref, options = {}) {
  const cfg = readGlobalConfig();
  const apiBase = cleanBase3(options.apiUrl ?? cfg.cardsApiUrl, DEFAULT_CARDS_API);
  const locale = normalizeLocale(options.locale ?? cfg.locale);
  const cacheKey = `${apiBase}|${locale}|${ref}`;
  const cached = cardCache.get(cacheKey);
  if (cached) return cached;
  const fetchMode = options.fetchMode ?? cfg.fetchMode ?? "batch";
  const promise = fetchMode === "single" ? fetchSingleCard(apiBase, ref, locale) : new Promise((resolve, reject) => {
    const queueKey = `${apiBase}|${locale}`;
    const list = batchQueues.get(queueKey) ?? [];
    list.push({ ref, resolve, reject });
    batchQueues.set(queueKey, list);
    if (!batchTimers.has(queueKey)) {
      batchTimers.set(
        queueKey,
        setTimeout(() => void flushBatchQueue(queueKey, apiBase, locale), BATCH_DELAY_MS)
      );
    }
  });
  const wrapped = promise.catch((err) => {
    cardCache.delete(cacheKey);
    throw err;
  });
  cardCache.set(cacheKey, wrapped);
  return wrapped;
}
function clearCardFetchCache() {
  cardCache.clear();
}
var SHADOW_EXTRA_CSS = `
:host {
  display: inline-block;
  position: relative;
  width: 100%;
  aspect-ratio: 744 / 1039;
  vertical-align: top;
}

.ac-wc-loading {
  width: 100%;
  aspect-ratio: 744 / 1039;
  border-radius: 4.5% / 3.22%;
  background: linear-gradient(135deg, rgba(30, 30, 34, 0.9), rgba(45, 45, 52, 0.7));
}

.ac-wc-prebuilt {
  position: relative;
  width: 100%;
  aspect-ratio: 744 / 1039;
  container-type: inline-size;
  border-radius: 4.5% / 3.22%;
  overflow: hidden;
  background: #141414;
}

.ac-wc-prebuilt-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`;
var AlteredCardElement = class extends HTMLElement {
  static get observedAttributes() {
    return [
      "ref",
      "locale",
      "collection",
      "mode",
      "api-url",
      "cdn-url",
      "community-cdn-url",
      "assets-url",
      "fetch-mode",
      "eager"
    ];
  }
  _card = null;
  _handle = null;
  _renderSeq = 0;
  _shadow;
  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: "open" });
  }
  get ref() {
    return this.getAttribute("ref") ?? "";
  }
  set ref(value) {
    this.setAttribute("ref", value);
  }
  get locale() {
    return normalizeLocale(this.getAttribute("locale") ?? readGlobalConfig().locale);
  }
  set locale(value) {
    this.setAttribute("locale", value);
  }
  get mode() {
    return (this.getAttribute("mode") ?? "").trim().toLowerCase();
  }
  set mode(value) {
    this.setAttribute("mode", value);
  }
  get card() {
    return this._card;
  }
  set card(value) {
    this._card = value;
    if (this.isConnected) void this.render();
  }
  connectedCallback() {
    void this.render();
  }
  disconnectedCallback() {
    this.disposeHandle();
  }
  attributeChangedCallback() {
    if (this.isConnected) void this.render();
  }
  disposeHandle() {
    if (this._handle) {
      this._handle.cleanup();
      this._handle = null;
    }
  }
  ensureShadowStyles(assetsBase) {
    injectCardRendererStyles(document, assetsBase);
    if (!this._shadow.querySelector("style[data-ac-wc]")) {
      const style = document.createElement("style");
      style.setAttribute("data-ac-wc", "true");
      style.textContent = `${buildFontFaceCss(assetsBase)}
${CARD_RENDERER_STYLES}
${SHADOW_EXTRA_CSS}`;
      this._shadow.appendChild(style);
    }
  }
  clearShadowContent() {
    for (const node of [...this._shadow.childNodes]) {
      if (node instanceof HTMLStyleElement && node.hasAttribute("data-ac-wc")) continue;
      this._shadow.removeChild(node);
    }
  }
  markReady(frameType = "") {
    this.dataset["ready"] = "true";
    if (!this.querySelector("canvas[data-ac-ready]")) {
      const marker = document.createElement("canvas");
      marker.width = 744;
      marker.height = 1039;
      marker.hidden = true;
      marker.setAttribute("aria-hidden", "true");
      marker.dataset["acReady"] = "true";
      this.appendChild(marker);
    }
    this.dispatchEvent(
      new CustomEvent("card-rendered", {
        detail: { reference: this.ref, frameType },
        bubbles: true
      })
    );
  }
  renderQrCodeOnly(card, locale, cdnUrl, communityCdnUrl) {
    const wrap = document.createElement("div");
    wrap.className = "ac-wc-prebuilt";
    const img = document.createElement("img");
    img.className = "ac-wc-prebuilt-img";
    img.alt = resolveLocalizedText(card.name, locale) || card.reference;
    img.crossOrigin = "anonymous";
    if (this.hasAttribute("eager")) img.setAttribute("fetchpriority", "high");
    const imgSrc = (card.hasCommunityImages ? cardImageUrl(card.reference, {
      locale,
      cdnUrl,
      communityCdnUrl,
      hasCommunityImages: true,
      imageVersion: card.imageVersion
    }) : resolveLocalizedText(card.imagePath, locale)) || cardImageUrl(card.reference, {
      locale,
      cdnUrl,
      communityCdnUrl,
      hasCommunityImages: card.hasCommunityImages,
      imageVersion: card.imageVersion
    });
    const rarity = resolveRarityRef(card);
    const qrPayload = buildQrPayload(card.reference, rarity, false);
    const { size, path } = qrModules(qrPayload);
    const qr = document.createElement("div");
    qr.className = "ac-card-qr";
    qr.innerHTML = `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><path d="${path}" fill="#000000"/></svg>`;
    const done = () => this.markReady("qrcode");
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
    img.src = imgSrc;
    wrap.appendChild(img);
    wrap.appendChild(qr);
    this.clearShadowContent();
    this._shadow.appendChild(wrap);
  }
  async render() {
    const seq = ++this._renderSeq;
    const cfg = readGlobalConfig();
    const assetsBase = cleanBase3(this.getAttribute("assets-url") ?? cfg.assetsBaseUrl, DEFAULT_ASSETS_BASE2);
    const cdnUrl = cleanBase3(this.getAttribute("cdn-url") ?? cfg.cdnUrl, DEFAULT_CDN_URL);
    const communityCdnUrl = this.getAttribute("community-cdn-url") ?? cfg.communityCdnUrl;
    const apiUrl = this.getAttribute("api-url") ?? cfg.cardsApiUrl;
    const locale = this.locale;
    this.ensureShadowStyles(assetsBase);
    delete this.dataset["ready"];
    this.disposeHandle();
    let card = this._card;
    const ref = this.ref.trim();
    if (!card || ref && card.reference !== ref) {
      if (!ref) {
        this.clearShadowContent();
        return;
      }
      this.clearShadowContent();
      const skeleton = document.createElement("div");
      skeleton.className = "ac-wc-loading";
      this._shadow.appendChild(skeleton);
      card = await fetchCardBatched(ref, {
        apiUrl,
        locale,
        fetchMode: this.getAttribute("fetch-mode") ?? void 0
      });
      if (seq !== this._renderSeq || !this.isConnected) return;
      if (!card) {
        card = { reference: ref };
      }
    }
    if (this.mode === "qrcode") {
      this.renderQrCodeOnly(card, locale, cdnUrl, communityCdnUrl);
      return;
    }
    const handle = renderCardElement(card, {
      locale,
      assetsBaseUrl: assetsBase,
      cdnUrl,
      communityCdnUrl,
      eager: this.hasAttribute("eager")
    });
    if (seq !== this._renderSeq || !this.isConnected) {
      handle.cleanup();
      return;
    }
    this._handle = handle;
    this.clearShadowContent();
    this._shadow.appendChild(handle.element);
    await handle.ready;
    if (seq !== this._renderSeq || !this.isConnected) return;
    this.markReady(handle.element.dataset["frameType"] ?? "");
  }
};
function registerAlteredCardElement(tagName = "altered-card") {
  if (typeof customElements !== "undefined" && !customElements.get(tagName)) {
    customElements.define(tagName, AlteredCardElement);
  }
}
var AlteredRenderApi = {
  version: "1.0.0",
  init(config = {}) {
    if (typeof window !== "undefined") {
      window.ALTERED_RENDER_CONFIG = { ...window.ALTERED_RENDER_CONFIG, ...config };
    }
    registerAlteredCardElement();
  },
  render(card, options = {}) {
    return renderCardElement(card, options);
  },
  mount(target, card, options = {}) {
    const handle = renderCardElement(card, options);
    target.replaceChildren(handle.element);
    return handle;
  },
  async mountFromApi(target, ref, options = {}) {
    const card = await fetchCardBatched(ref, { apiUrl: options.apiUrl, locale: options.locale }) ?? {
      reference: ref
    };
    const handle = renderCardElement(card, options);
    target.replaceChildren(handle.element);
    return handle;
  },
  exportImages(card, options = {}) {
    return exportCardImages(card, options);
  },
  exportLocales(card, options = {}) {
    return exportCardLocales(card, options);
  },
  DEFAULT_ART_CONFIG,
  communitySetLogoUrl,
  isAdobeRgbCdnSet,
  pickCanonicalCommon,
  toCardRenderDataFromApi
};
if (typeof window !== "undefined") {
  window.AlteredRender = AlteredRenderApi;
  registerAlteredCardElement();
}
export {
  AlteredCardElement,
  AlteredRenderApi,
  BADGE_VARIANT_FILE,
  BIOME_SPECS,
  CARD_HEIGHT,
  CARD_RENDERER_STYLES,
  CARD_WIDTH,
  CIRCLED_DIGITS,
  DEFAULT_ART_CONFIG,
  DEFAULT_BG_TRANSFORM,
  DEFAULT_CDN_URL,
  EXTRA_MAIN_LINE_CHARS,
  EXTRA_SUPPORT_LINE_CHARS,
  FRAME_LAYOUTS,
  ICONS,
  OFFICIAL_SET_LOGOS,
  PEN_GLYPH,
  THREE_LANDMARK_HERO_RE,
  VALID_FACTIONS,
  artistNameOf,
  assetRefOf,
  biomeVariants,
  buildEmbeddedFontCss,
  buildFontFaceCss,
  buildQrPayload,
  canvasToBlob2 as canvasToBlob,
  cardAssetUrl,
  cardEffects,
  cardIllustrationSources,
  cardImageUrl,
  clearCardFetchCache,
  collectorNumberOf,
  communitySetLogoUrl,
  drawTransformedArtwork,
  echoText,
  effectFontPx,
  effectLines,
  ensureCardFontsLoaded,
  exportCardImages,
  exportCardLocales,
  extractHeroPortraitCanvas,
  factionOfReference,
  fetchCardBatched,
  frameAssetPath,
  frameVariantOf,
  hasTokenRecallCost,
  heroArtUrls,
  heroPortraitRef,
  heroPortraitUrl,
  heroStatLabels,
  highlightRareEffectDiff,
  inferAdobeRgbSourceForBlob,
  injectCardRendererStyles,
  isAdobeRgbCdnSet,
  isCardReference,
  isExpeditionPermanent,
  isFanReference,
  isFeatPermanent,
  isLandmarkPermanent,
  isOutOfFactionRef,
  isRareDiffMarked,
  isUniqueReference,
  linesHtml,
  makeQrNonce,
  needsAdobeRgbToSrgbCorrection,
  normalizeBgTransform,
  normalizeLocale,
  parseCardReference,
  permanentReminderText,
  pickCanonicalCommon,
  printedLength,
  qrModules,
  qrVersion,
  rarityFromReference,
  rawEffectLength,
  registerAlteredCardElement,
  renderCardElement,
  resolveFactionCode,
  resolveLocalizedText,
  resolveRareStatDiffs,
  resolveRarityRef,
  selectFrameType,
  setOfReference,
  splitFeatCompletedEffect,
  stripRareDiffMarker,
  supportFontPx,
  toCardRenderDataFromApi,
  typeLineOf,
  uniqueArtUrls,
  uniqueCardId
};
//# sourceMappingURL=index.js.map
