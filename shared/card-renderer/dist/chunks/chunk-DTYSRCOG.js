// src/cdn.ts
var DEFAULT_CDN_URL = "https://cdn.alteredcore.org";
var SUPPORTED_LOCALES = ["en", "fr", "es", "de", "it"];
var ADOBE_RGB_CDN_SETS = /* @__PURE__ */ new Set(["CORE", "COREKS", "ALIZE", "BISE", "CYCLONE", "EOLE"]);
var PRE_EXALTED_CDN_SETS = /* @__PURE__ */ new Set(["CORE", "COREKS", "ALIZE", "BISE", "CYCLONE"]);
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
var UNIQUE_INSTANCE_REF_RE = /^(?:ALT|FAN)_[A-Z0-9]+_[A-Z]+_[A-Z]{2}_\d+_U_\d+$/i;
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
function isUniqueInstanceReference(ref) {
  return UNIQUE_INSTANCE_REF_RE.test(ref.trim());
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
  if (preserveVariant) {
    return trimmed;
  }
  if (raw.length > 6 && raw[1] === "DUSTERCB") {
    return `${raw[0]}_DUSTER_A_${raw[3]}_${raw[4]}_${raw[5]}`;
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
  if (!trimmed || trimmed === "." || trimmed === ".." || trimmed.includes("..") || /[\\/]/.test(trimmed)) {
    return null;
  }
  return encodeURIComponent(trimmed);
}
function cardImageUrl(ref, opts = {}) {
  const cleanRef = ref.trim().toUpperCase();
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
  const cleanRef = ref.trim().toUpperCase();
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
    if (set === "COREKS") {
      const coreId = safeSegment(id.replace("_COREKS_", "_CORE_"));
      if (coreId) out.push(`${cdnBase}/illustrations/CORE/${coreId}_U_FRAMELESS_${segFrame}.webp`);
    }
    out.push(`${cdnBase}/illustrations/${segSet}/${segId}_U_FRAMELESS_${segFrame}.webp`);
    out.push(`${cdnBase}/cards/assets/${segSet}/${segId}_U.webp`);
  }
  return out;
}
function heroArtUrls(ref, opts = {}) {
  const cleanRef = ref.trim().toUpperCase();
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
      const variants = frameVariant === "T1" ? ["T1"] : [frameVariant, "T1"];
      for (const v of variants) {
        const urls = uniqueArtUrls(ref, v, {
          cdnUrl: opts.cdnUrl,
          communityCdnUrl: opts.communityCdnUrl,
          hasCommunityImages: false
        });
        for (const u of urls) {
          if (v !== variants[variants.length - 1] && u.includes("/cards/assets/")) continue;
          if (!out.includes(u)) out.push(u);
        }
      }
    } else if (ref && set) {
      const refUpper = ref.toUpperCase();
      const setUpper = set.toUpperCase();
      const parts = refUpper.split("_");
      const isPreExaltedE = parts.length >= 6 && parts[5].startsWith("E") && PRE_EXALTED_CDN_SETS.has(setUpper);
      const artRarity = isPreExaltedE ? "C" : parts[5]?.charAt(0);
      const bgref = parts.length >= 6 && artRarity ? `${parts.slice(0, 5).join("_")}_${artRarity}` : refUpper;
      const assetRef = isPreExaltedE ? bgref : refUpper;
      const segSet = safeSegment(setUpper);
      const segRef = safeSegment(assetRef);
      const segBg = safeSegment(bgref);
      if (segSet && segRef && segBg) {
        if (setUpper === "COREKS") {
          const coreBg = safeSegment(bgref.replace("_COREKS_", "_CORE_"));
          if (coreBg) out.push(`${cdnBase}/illustrations/CORE/${coreBg}_FRAMELESS_${frameVariant}.webp`);
        }
        out.push(`${cdnBase}/illustrations/${segSet}/${segBg}_FRAMELESS_${frameVariant}.webp`);
        if (frameVariant !== "T1") {
          if (setUpper === "COREKS") {
            const coreBg = safeSegment(bgref.replace("_COREKS_", "_CORE_"));
            if (coreBg) out.push(`${cdnBase}/illustrations/CORE/${coreBg}_FRAMELESS_T1.webp`);
          }
          out.push(`${cdnBase}/illustrations/${segSet}/${segBg}_FRAMELESS_T1.webp`);
        }
        out.push(`${cdnBase}/cards/assets/${segSet}/${segRef}.webp`);
      }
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
  const ref = set?.reference?.trim().toUpperCase();
  const hasLogo = opts.setHasLogo ?? set?.hasLogo ?? false;
  if (!ref || !hasLogo) return null;
  const segRef = safeSegment(ref);
  if (!segRef) return null;
  const rawExt = (opts.setLogoExtension?.trim() || set?.logoExtension?.trim() || "svg").replace(/^\./, "").toLowerCase();
  const ext = /^[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : "svg";
  const ver = opts.setLogoVersion ?? set?.logoVersion ?? 0;
  const base = cleanCommunityBase(opts);
  return appendVersion(`${base}/community/assets/logos/${segRef}.${ext}`, ver);
}

export {
  DEFAULT_CDN_URL,
  isAdobeRgbCdnSet,
  needsAdobeRgbToSrgbCorrection,
  normalizeLocale,
  resolveLocalizedText,
  isCardReference,
  parseCardReference,
  setOfReference,
  factionOfReference,
  isFanReference,
  isUniqueReference,
  isUniqueInstanceReference,
  uniqueCardId,
  assetRefOf,
  heroPortraitRef,
  rarityFromReference,
  safeSegment,
  cardImageUrl,
  cardAssetUrl,
  heroPortraitUrl,
  uniqueArtUrls,
  heroArtUrls,
  cardIllustrationSources,
  communitySetLogoUrl
};
//# sourceMappingURL=chunk-DTYSRCOG.js.map
