import {
  exportCardImages,
  exportCardLocales
} from "./chunk-Q64Q5G2S.js";
import {
  ADOBE_RGB_FILTER_ID,
  CARD_RENDERER_STYLES,
  DEFAULT_BG_TRANSFORM,
  buildFontFaceCss,
  buildQrPayload,
  buildQrSvg,
  createAdobeRgbFilterSvg,
  injectCardRendererStyles,
  renderCardElement,
  resolveRarityRef
} from "./chunk-ZVZZMELQ.js";
import {
  DEFAULT_ASSETS_BASE,
  DEFAULT_CARDS_API,
  LruMap,
  cleanBase,
  sanitizeCssUrl
} from "./chunk-LOU42FUL.js";
import {
  DEFAULT_CDN_URL,
  cardImageUrl,
  communitySetLogoUrl,
  isAdobeRgbCdnSet,
  normalizeLocale,
  resolveLocalizedText
} from "./chunk-ATEFEGC3.js";

// src/api-adapter.ts
var DEFAULT_ART_CONFIG = DEFAULT_BG_TRANSFORM;
function pickCanonicalCommon(prints, targetPrint) {
  const commons = (prints ?? []).filter((p) => {
    const r = p?.rarityReference?.trim().toUpperCase();
    return r === "C" || r === "COMMON";
  });
  if (commons.length === 0) return null;
  const targetSet = targetPrint?.setReference ?? "";
  if (targetSet) {
    const sameSet = commons.find((c) => c.setReference === targetSet && c.productReference === "B" && !c.reprintOf) ?? commons.find((c) => c.setReference === targetSet);
    if (sameSet) return sameSet;
  }
  return commons.find((c) => c.productReference === "B" && !c.reprintOf) ?? commons[0] ?? null;
}
function goldTextOf(lines) {
  const byLocale = {};
  for (const line of lines ?? []) {
    for (const [locale, text] of Object.entries(line.gold ?? {})) {
      if (text.trim()) (byLocale[locale] ??= []).push(text);
    }
  }
  const entries = Object.entries(byLocale).map(([locale, texts]) => [locale, texts.join("\n")]);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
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
    goldText: goldTextOf(card?.effects),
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
var BATCH_DELAY_MS = 16;
var CARD_CACHE_MAX = 500;
var SINGLE_FALLBACK_CONCURRENCY = 6;
var cardCache = new LruMap(CARD_CACHE_MAX);
var batchQueues = /* @__PURE__ */ new Map();
var batchTimers = /* @__PURE__ */ new Map();
var shadowSheetCache = /* @__PURE__ */ new Map();
var mountHandles = /* @__PURE__ */ new WeakMap();
var mountSeqs = /* @__PURE__ */ new WeakMap();
function normalizeRef(ref) {
  return ref.trim().toUpperCase();
}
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
      const normRef = normalizeRef(ref);
      const exact = list.find((c) => normalizeRef(c.reference) === normRef) ?? list[0];
      if (exact) return exact;
    } catch {
    }
  }
  return null;
}
async function runWithConcurrency(items, limit, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}
async function flushBatchQueue(queueKey, apiBase, locale) {
  batchTimers.delete(queueKey);
  const items = batchQueues.get(queueKey) ?? [];
  batchQueues.delete(queueKey);
  if (items.length === 0) return;
  const uniqueRefs = [...new Set(items.map((i) => i.ref))];
  const resolvedMap = /* @__PURE__ */ new Map();
  try {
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
          if (card?.reference) resolvedMap.set(normalizeRef(card.reference), card);
        }
      }
    } catch {
    }
    const missingRefs = uniqueRefs.filter((r) => !resolvedMap.has(r));
    if (missingRefs.length > 0) {
      await runWithConcurrency(missingRefs, SINGLE_FALLBACK_CONCURRENCY, async (ref) => {
        resolvedMap.set(ref, await fetchSingleCard(apiBase, ref, locale));
      });
    }
  } finally {
    for (const item of items) {
      item.resolve(resolvedMap.get(item.ref) ?? null);
    }
  }
}
function fetchCardBatched(ref, options = {}) {
  const cfg = readGlobalConfig();
  const apiBase = cleanBase(options.apiUrl ?? cfg.cardsApiUrl, DEFAULT_CARDS_API);
  const locale = normalizeLocale(options.locale ?? cfg.locale);
  const normRef = normalizeRef(ref);
  const cacheKey = `${apiBase}|${locale}|${normRef}`;
  const cached = cardCache.get(cacheKey);
  if (cached) return cached;
  const fetchMode = options.fetchMode ?? cfg.fetchMode ?? "batch";
  const promise = fetchMode === "single" ? fetchSingleCard(apiBase, normRef, locale) : new Promise((resolve) => {
    const queueKey = `${apiBase}|${locale}`;
    const list = batchQueues.get(queueKey) ?? [];
    list.push({ ref: normRef, resolve });
    batchQueues.set(queueKey, list);
    if (!batchTimers.has(queueKey)) {
      batchTimers.set(
        queueKey,
        setTimeout(() => void flushBatchQueue(queueKey, apiBase, locale), BATCH_DELAY_MS)
      );
    }
  });
  const wrapped = promise.then((card) => {
    if (card === null && cardCache.get(cacheKey) === wrapped) {
      cardCache.delete(cacheKey);
    }
    return card;
  }).catch((err) => {
    if (cardCache.get(cacheKey) === wrapped) {
      cardCache.delete(cacheKey);
    }
    throw err;
  });
  cardCache.set(cacheKey, wrapped);
  return wrapped;
}
function clearCardFetchCache() {
  for (const timer of batchTimers.values()) clearTimeout(timer);
  batchTimers.clear();
  for (const items of batchQueues.values()) {
    for (const item of items) item.resolve(null);
  }
  batchQueues.clear();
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
var BaseElement = typeof HTMLElement !== "undefined" ? HTMLElement : class {
};
var AlteredCardElement = class extends BaseElement {
  static get observedAttributes() {
    return [
      "ref",
      "locale",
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
  _qrCleanup = null;
  _shadowBase = "";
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
  attributeChangedCallback(_name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (this.isConnected) void this.render();
  }
  disposeHandle() {
    if (this._qrCleanup) {
      this._qrCleanup();
      this._qrCleanup = null;
    }
    if (this._handle) {
      this._handle.cleanup();
      this._handle = null;
    }
  }
  ensureShadowStyles(assetsBase) {
    const safeBase = sanitizeCssUrl(assetsBase, DEFAULT_ASSETS_BASE);
    injectCardRendererStyles(document, safeBase);
    if (this._shadowBase === safeBase) return;
    this._shadowBase = safeBase;
    const cssText = `${buildFontFaceCss(safeBase)}
${CARD_RENDERER_STYLES}
${SHADOW_EXTRA_CSS}`;
    if ("adoptedStyleSheets" in this._shadow && typeof CSSStyleSheet !== "undefined" && typeof CSSStyleSheet.prototype.replaceSync === "function") {
      let sheet = shadowSheetCache.get(safeBase);
      if (!sheet) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        shadowSheetCache.set(safeBase, sheet);
      }
      this._shadow.adoptedStyleSheets = [sheet];
    } else {
      let style = this._shadow.querySelector("style[data-ac-wc]");
      if (!style) {
        style = document.createElement("style");
        style.setAttribute("data-ac-wc", "true");
        this._shadow.appendChild(style);
      }
      style.textContent = cssText;
    }
    if (!this._shadow.querySelector(`#${ADOBE_RGB_FILTER_ID}`)) {
      const filterSvg = createAdobeRgbFilterSvg(document, ADOBE_RGB_FILTER_ID);
      filterSvg.setAttribute("data-ac-wc", "true");
      this._shadow.appendChild(filterSvg);
    }
  }
  clearShadowContent() {
    for (const node of [...this._shadow.childNodes]) {
      if (node instanceof Element && node.hasAttribute("data-ac-wc")) continue;
      this._shadow.removeChild(node);
    }
  }
  markReady(frameType = "", reference) {
    this.dataset["ready"] = "true";
    if (!this.querySelector("canvas[data-ac-ready]")) {
      const marker = document.createElement("canvas");
      marker.width = 1;
      marker.height = 1;
      marker.hidden = true;
      marker.setAttribute("aria-hidden", "true");
      marker.dataset["acReady"] = "true";
      this.appendChild(marker);
    }
    this.dispatchEvent(
      new CustomEvent("card-rendered", {
        detail: { reference: reference || this.ref, frameType },
        bubbles: true
      })
    );
  }
  renderQrCodeOnly(seq, card, locale, cdnUrl, communityCdnUrl) {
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
    const qr = document.createElement("div");
    qr.className = "ac-card-qr";
    qr.innerHTML = buildQrSvg(qrPayload);
    const done = () => {
      if (seq !== this._renderSeq || !this.isConnected) return;
      this.markReady("qrcode", card.reference);
    };
    const cleanup = () => {
      img.removeEventListener("load", done);
      img.removeEventListener("error", done);
    };
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
    this._qrCleanup = cleanup;
    img.src = imgSrc;
    wrap.appendChild(img);
    wrap.appendChild(qr);
    this.clearShadowContent();
    this._shadow.appendChild(wrap);
  }
  async render() {
    const seq = ++this._renderSeq;
    const cfg = readGlobalConfig();
    const assetsBase = cleanBase(this.getAttribute("assets-url") ?? cfg.assetsBaseUrl, DEFAULT_ASSETS_BASE);
    const cdnUrl = cleanBase(this.getAttribute("cdn-url") ?? cfg.cdnUrl, DEFAULT_CDN_URL);
    const communityCdnUrl = this.getAttribute("community-cdn-url") ?? cfg.communityCdnUrl;
    const apiUrl = this.getAttribute("api-url") ?? cfg.cardsApiUrl;
    const locale = this.locale;
    this.ensureShadowStyles(assetsBase);
    delete this.dataset["ready"];
    this.disposeHandle();
    let card = this._card;
    const ref = this.ref.trim();
    if (!card || ref && normalizeRef(card.reference) !== normalizeRef(ref)) {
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
      this.renderQrCodeOnly(seq, card, locale, cdnUrl, communityCdnUrl);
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
    this.markReady(handle.element.dataset["frameType"] ?? "", card.reference);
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
    const cfg = readGlobalConfig();
    return renderCardElement(card, {
      assetsBaseUrl: cfg.assetsBaseUrl,
      cdnUrl: cfg.cdnUrl,
      communityCdnUrl: cfg.communityCdnUrl,
      locale: cfg.locale,
      ...options
    });
  },
  mount(target, card, options = {}) {
    mountHandles.get(target)?.cleanup();
    const cfg = readGlobalConfig();
    const handle = renderCardElement(card, {
      assetsBaseUrl: cfg.assetsBaseUrl,
      cdnUrl: cfg.cdnUrl,
      communityCdnUrl: cfg.communityCdnUrl,
      locale: cfg.locale,
      ...options
    });
    mountHandles.set(target, handle);
    target.replaceChildren(handle.element);
    return handle;
  },
  async mountFromApi(target, ref, options = {}) {
    const seq = (mountSeqs.get(target) ?? 0) + 1;
    mountSeqs.set(target, seq);
    const cfg = readGlobalConfig();
    const merged = {
      assetsBaseUrl: cfg.assetsBaseUrl,
      cdnUrl: cfg.cdnUrl,
      communityCdnUrl: cfg.communityCdnUrl,
      locale: cfg.locale,
      apiUrl: cfg.cardsApiUrl,
      ...options
    };
    const card = await fetchCardBatched(ref, { apiUrl: merged.apiUrl, locale: merged.locale }) ?? {
      reference: ref
    };
    if (mountSeqs.get(target) !== seq) return null;
    mountHandles.get(target)?.cleanup();
    const handle = renderCardElement(card, merged);
    mountHandles.set(target, handle);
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

export {
  DEFAULT_ART_CONFIG,
  pickCanonicalCommon,
  goldTextOf,
  toCardRenderDataFromApi,
  fetchCardBatched,
  clearCardFetchCache,
  AlteredCardElement,
  registerAlteredCardElement,
  AlteredRenderApi
};
//# sourceMappingURL=chunk-BGEJQDHC.js.map
