import { DEFAULT_ART_CONFIG, pickCanonicalCommon, toCardRenderDataFromApi } from './api-adapter';
import { cardImageUrl, communitySetLogoUrl, DEFAULT_CDN_URL, isAdobeRgbCdnSet, normalizeLocale, resolveLocalizedText } from './cdn';
import {
  ADOBE_RGB_FILTER_ID,
  buildFontFaceCss,
  CARD_RENDERER_STYLES,
  createAdobeRgbFilterSvg,
  injectCardRendererStyles,
  renderCardElement,
  type RenderedCardHandle,
} from './dom';
import { exportCardImages, exportCardLocales } from './export';
import { resolveRarityRef } from './frames';
import { buildQrPayload, qrModules } from './qr';
import type {
  CardLocale,
  CardRenderData,
  CardRenderOptions,
  ExportCardBlobs,
  ExportCardLocalesBlobs,
  ExportCardLocalesOptions,
  ExportCardOptions,
} from './types';

export interface AlteredRendererGlobalConfig {
  cardsApiUrl?: string;
  cdnUrl?: string;
  communityCdnUrl?: string;
  assetsBaseUrl?: string;
  fetchMode?: 'batch' | 'single';
  locale?: CardLocale | string;
}

declare global {
  interface Window {
    ALTERED_RENDER_CONFIG?: AlteredRendererGlobalConfig;
    AC_CDN_CONFIG?: { cdnUrl?: string; communityCdnUrl?: string; cardsApiUrl?: string };
    AlteredRender?: typeof AlteredRenderApi;
  }
}

const DEFAULT_CARDS_API = 'https://cards.alteredcore.org';
const DEFAULT_ASSETS_BASE = '/assets/card-renderer';
const BATCH_DELAY_MS = 16;
const CARD_CACHE_MAX = 500;

interface PendingBatchRequest {
  ref: string;
  resolve: (card: CardRenderData | null) => void;
  reject: (err: unknown) => void;
}

const cardCache = new Map<string, Promise<CardRenderData | null>>();
const batchQueues = new Map<string, PendingBatchRequest[]>();
const batchTimers = new Map<string, ReturnType<typeof setTimeout>>();

function readGlobalConfig(): AlteredRendererGlobalConfig {
  if (typeof window === 'undefined') return {};
  const ac = window.AC_CDN_CONFIG;
  const rc = window.ALTERED_RENDER_CONFIG;
  return {
    ...(ac?.cdnUrl ? { cdnUrl: ac.cdnUrl } : {}),
    ...(ac?.communityCdnUrl ? { communityCdnUrl: ac.communityCdnUrl } : {}),
    ...(ac?.cardsApiUrl ? { cardsApiUrl: ac.cardsApiUrl } : {}),
    ...rc,
  };
}

function cleanBase(url: string | undefined, fallback: string): string {
  return (url && url.trim() ? url : fallback).replace(/\/+$/, '');
}

function extractBatchItems(payload: unknown): CardRenderData[] {
  if (Array.isArray(payload)) return payload as CardRenderData[];
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj['cards'])) return obj['cards'] as CardRenderData[];
    if (Array.isArray(obj['items'])) return obj['items'] as CardRenderData[];
    if (Array.isArray(obj['hydra:member'])) return obj['hydra:member'] as CardRenderData[];
    const values = Object.values(obj).filter(
      (v): v is CardRenderData => Boolean(v && typeof v === 'object' && 'reference' in (v as object)),
    );
    if (values.length > 0) return values;
  }
  return [];
}

async function fetchSingleCard(apiBase: string, ref: string, locale: CardLocale): Promise<CardRenderData | null> {
  const encoded = encodeURIComponent(ref);
  const candidates = [
    `${apiBase}/api/cards/reference/${encoded}?locale=${locale}`,
    `${apiBase}/api/cards?reference=${encoded}&locale=${locale}`,
  ];
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      if (json && typeof json === 'object' && 'reference' in (json as object)) {
        return json as CardRenderData;
      }
      const list = extractBatchItems(json);
      const exact = list.find((c) => c.reference === ref) ?? list[0];
      if (exact) return exact;
    } catch {
      // try next fallback endpoint
    }
  }
  return null;
}

async function flushBatchQueue(queueKey: string, apiBase: string, locale: CardLocale): Promise<void> {
  batchTimers.delete(queueKey);
  const items = batchQueues.get(queueKey) ?? [];
  batchQueues.delete(queueKey);
  if (items.length === 0) return;

  const uniqueRefs = [...new Set(items.map((i) => i.ref))];
  const resolvedMap = new Map<string, CardRenderData | null>();

  try {
    const res = await fetch(`${apiBase}/api/cards/batch?locale=${locale}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ references: uniqueRefs }),
    });
    if (res.ok) {
      const json = (await res.json()) as unknown;
      for (const card of extractBatchItems(json)) {
        if (card?.reference) resolvedMap.set(card.reference, card);
      }
    }
  } catch {
    // fall through to single fallback for unresolved references
  }

  const missingRefs = uniqueRefs.filter((r) => !resolvedMap.has(r));
  if (missingRefs.length > 0) {
    await Promise.all(
      missingRefs.map(async (ref) => {
        resolvedMap.set(ref, await fetchSingleCard(apiBase, ref, locale));
      }),
    );
  }

  for (const item of items) {
    item.resolve(resolvedMap.get(item.ref) ?? null);
  }
}

export function fetchCardBatched(
  ref: string,
  options: { apiUrl?: string; locale?: CardLocale | string; fetchMode?: 'batch' | 'single' } = {},
): Promise<CardRenderData | null> {
  const cfg = readGlobalConfig();
  const apiBase = cleanBase(options.apiUrl ?? cfg.cardsApiUrl, DEFAULT_CARDS_API);
  const locale = normalizeLocale(options.locale ?? cfg.locale);
  const cacheKey = `${apiBase}|${locale}|${ref}`;

  const cached = cardCache.get(cacheKey);
  if (cached) {
    // True LRU touch-on-hit
    cardCache.delete(cacheKey);
    cardCache.set(cacheKey, cached);
    return cached;
  }

  const fetchMode = options.fetchMode ?? cfg.fetchMode ?? 'batch';
  const promise =
    fetchMode === 'single'
      ? fetchSingleCard(apiBase, ref, locale)
      : new Promise<CardRenderData | null>((resolve, reject) => {
          const queueKey = `${apiBase}|${locale}`;
          const list = batchQueues.get(queueKey) ?? [];
          list.push({ ref, resolve, reject });
          batchQueues.set(queueKey, list);
          if (!batchTimers.has(queueKey)) {
            batchTimers.set(
              queueKey,
              setTimeout(() => void flushBatchQueue(queueKey, apiBase, locale), BATCH_DELAY_MS),
            );
          }
        });

  const wrapped = promise
    .then((card) => {
      if (card === null && cardCache.get(cacheKey) === wrapped) {
        cardCache.delete(cacheKey);
      }
      return card;
    })
    .catch((err) => {
      if (cardCache.get(cacheKey) === wrapped) {
        cardCache.delete(cacheKey);
      }
      throw err;
    });

  if (cardCache.size >= CARD_CACHE_MAX) {
    const oldest = cardCache.keys().next().value;
    if (oldest !== undefined) cardCache.delete(oldest);
  }
  cardCache.set(cacheKey, wrapped);
  return wrapped;
}

export function clearCardFetchCache(): void {
  cardCache.clear();
}

const SHADOW_EXTRA_CSS = `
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

export class AlteredCardElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return [
      'ref',
      'locale',
      'collection',
      'mode',
      'api-url',
      'cdn-url',
      'community-cdn-url',
      'assets-url',
      'fetch-mode',
      'eager',
    ];
  }

  private _card: CardRenderData | null = null;
  private _handle: RenderedCardHandle | null = null;
  private _renderSeq = 0;
  private _shadow: ShadowRoot;

  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: 'open' });
  }

  get ref(): string {
    return this.getAttribute('ref') ?? '';
  }

  set ref(value: string) {
    this.setAttribute('ref', value);
  }

  get locale(): CardLocale {
    return normalizeLocale(this.getAttribute('locale') ?? readGlobalConfig().locale);
  }

  set locale(value: string) {
    this.setAttribute('locale', value);
  }

  get mode(): string {
    return (this.getAttribute('mode') ?? '').trim().toLowerCase();
  }

  set mode(value: string) {
    this.setAttribute('mode', value);
  }

  get card(): CardRenderData | null {
    return this._card;
  }

  set card(value: CardRenderData | null) {
    this._card = value;
    if (this.isConnected) void this.render();
  }

  connectedCallback(): void {
    void this.render();
  }

  disconnectedCallback(): void {
    this.disposeHandle();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) void this.render();
  }

  private disposeHandle(): void {
    if (this._handle) {
      this._handle.cleanup();
      this._handle = null;
    }
  }

  private ensureShadowStyles(assetsBase: string): void {
    injectCardRendererStyles(document, assetsBase);
    if (!this._shadow.querySelector('style[data-ac-wc]')) {
      const style = document.createElement('style');
      style.setAttribute('data-ac-wc', 'true');
      style.textContent = `${buildFontFaceCss(assetsBase)}\n${CARD_RENDERER_STYLES}\n${SHADOW_EXTRA_CSS}`;
      this._shadow.appendChild(style);
    }
    if (!this._shadow.querySelector(`#${ADOBE_RGB_FILTER_ID}`)) {
      const filterSvg = createAdobeRgbFilterSvg(document, ADOBE_RGB_FILTER_ID);
      filterSvg.setAttribute('data-ac-wc', 'true');
      this._shadow.appendChild(filterSvg);
    }
  }

  private clearShadowContent(): void {
    for (const node of [...this._shadow.childNodes]) {
      if (node instanceof Element && node.hasAttribute('data-ac-wc')) continue;
      this._shadow.removeChild(node);
    }
  }

  private markReady(frameType = ''): void {
    this.dataset['ready'] = 'true';
    if (!this.querySelector('canvas[data-ac-ready]')) {
      const marker = document.createElement('canvas');
      marker.width = 1;
      marker.height = 1;
      marker.hidden = true;
      marker.setAttribute('aria-hidden', 'true');
      marker.dataset['acReady'] = 'true';
      this.appendChild(marker);
    }
    this.dispatchEvent(
      new CustomEvent('card-rendered', {
        detail: { reference: this.ref, frameType },
        bubbles: true,
      }),
    );
  }

  private renderQrCodeOnly(card: CardRenderData, locale: CardLocale, cdnUrl: string, communityCdnUrl?: string): void {
    const wrap = document.createElement('div');
    wrap.className = 'ac-wc-prebuilt';

    const img = document.createElement('img');
    img.className = 'ac-wc-prebuilt-img';
    img.alt = resolveLocalizedText(card.name, locale) || card.reference;
    img.crossOrigin = 'anonymous';
    if (this.hasAttribute('eager')) img.setAttribute('fetchpriority', 'high');

    const imgSrc =
      (card.hasCommunityImages
        ? cardImageUrl(card.reference, {
            locale,
            cdnUrl,
            communityCdnUrl,
            hasCommunityImages: true,
            imageVersion: card.imageVersion,
          })
        : resolveLocalizedText(card.imagePath, locale)) ||
      cardImageUrl(card.reference, {
        locale,
        cdnUrl,
        communityCdnUrl,
        hasCommunityImages: card.hasCommunityImages,
        imageVersion: card.imageVersion,
      });

    const rarity = resolveRarityRef(card);
    const qrPayload = buildQrPayload(card.reference, rarity, false);
    const { size, path } = qrModules(qrPayload);

    const qr = document.createElement('div');
    qr.className = 'ac-card-qr';
    qr.innerHTML = `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><path d="${path}" fill="#000000"/></svg>`;

    const done = () => this.markReady('qrcode');
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
    img.src = imgSrc;

    wrap.appendChild(img);
    wrap.appendChild(qr);
    this.clearShadowContent();
    this._shadow.appendChild(wrap);
  }

  async render(): Promise<void> {
    const seq = ++this._renderSeq;
    const cfg = readGlobalConfig();
    const assetsBase = cleanBase(this.getAttribute('assets-url') ?? cfg.assetsBaseUrl, DEFAULT_ASSETS_BASE);
    const cdnUrl = cleanBase(this.getAttribute('cdn-url') ?? cfg.cdnUrl, DEFAULT_CDN_URL);
    const communityCdnUrl = this.getAttribute('community-cdn-url') ?? cfg.communityCdnUrl;
    const apiUrl = this.getAttribute('api-url') ?? cfg.cardsApiUrl;
    const locale = this.locale;

    this.ensureShadowStyles(assetsBase);
    delete this.dataset['ready'];
    this.disposeHandle();

    let card = this._card;
    const ref = this.ref.trim();
    if (!card || (ref && card.reference !== ref)) {
      if (!ref) {
        this.clearShadowContent();
        return;
      }
      this.clearShadowContent();
      const skeleton = document.createElement('div');
      skeleton.className = 'ac-wc-loading';
      this._shadow.appendChild(skeleton);

      card = await fetchCardBatched(ref, {
        apiUrl,
        locale,
        fetchMode: (this.getAttribute('fetch-mode') as 'batch' | 'single' | null) ?? undefined,
      });
      if (seq !== this._renderSeq || !this.isConnected) return;
      if (!card) {
        card = { reference: ref };
      }
    }

    if (this.mode === 'qrcode') {
      this.renderQrCodeOnly(card, locale, cdnUrl, communityCdnUrl);
      return;
    }

    const handle = renderCardElement(card, {
      locale,
      assetsBaseUrl: assetsBase,
      cdnUrl,
      communityCdnUrl,
      eager: this.hasAttribute('eager'),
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
    this.markReady(handle.element.dataset['frameType'] ?? '');
  }
}

export function registerAlteredCardElement(tagName = 'altered-card'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, AlteredCardElement);
  }
}

export const AlteredRenderApi = {
  version: '1.0.0',

  init(config: AlteredRendererGlobalConfig = {}): void {
    if (typeof window !== 'undefined') {
      window.ALTERED_RENDER_CONFIG = { ...window.ALTERED_RENDER_CONFIG, ...config };
    }
    registerAlteredCardElement();
  },

  render(card: CardRenderData, options: CardRenderOptions = {}): RenderedCardHandle {
    return renderCardElement(card, options);
  },

  mount(target: Element, card: CardRenderData, options: CardRenderOptions = {}): RenderedCardHandle {
    const handle = renderCardElement(card, options);
    target.replaceChildren(handle.element);
    return handle;
  },

  async mountFromApi(
    target: Element,
    ref: string,
    options: CardRenderOptions & { apiUrl?: string } = {},
  ): Promise<RenderedCardHandle> {
    const card = (await fetchCardBatched(ref, { apiUrl: options.apiUrl, locale: options.locale })) ?? {
      reference: ref,
    };
    const handle = renderCardElement(card, options);
    target.replaceChildren(handle.element);
    return handle;
  },

  exportImages(card: CardRenderData, options: ExportCardOptions = {}): Promise<ExportCardBlobs> {
    return exportCardImages(card, options);
  },

  exportLocales(card: CardRenderData, options: ExportCardLocalesOptions = {}): Promise<ExportCardLocalesBlobs> {
    return exportCardLocales(card, options);
  },

  DEFAULT_ART_CONFIG,
  communitySetLogoUrl,
  isAdobeRgbCdnSet,
  pickCanonicalCommon,
  toCardRenderDataFromApi,
};
