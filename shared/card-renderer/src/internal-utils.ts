import type { CardLocale } from './types';

export const DEFAULT_ASSETS_BASE = '/assets/card-renderer';
export const DEFAULT_CARDS_API = 'https://cards.alteredcore.org';
export const SVG_NS = 'http://www.w3.org/2000/svg';
export const ADOBE_RGB_TO_SRGB_MATRIX = '1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0';
export const ALL_CARD_LOCALES: readonly CardLocale[] = ['en', 'fr', 'es', 'de', 'it'];
export const FEAT_COMPLETED_LINE_RE = /^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;

export interface CardFontSpec {
  readonly family: string;
  readonly weight: string;
  readonly style: 'normal' | 'italic';
  readonly woff2: string;
  readonly ttf?: string;
  readonly format: 'woff2' | 'opentype';
  readonly mime: string;
  readonly loadSpec: string;
}

/** Active fonts required by `@alteredcore/card-renderer` (excludes unused legacy `NotoSansSymbols-circled`). */
export const CARD_FONT_MANIFEST: readonly CardFontSpec[] = [
  {
    family: 'HapticPro',
    weight: '400',
    style: 'normal',
    woff2: 'HapticPro-Regular.woff2',
    ttf: 'HapticPro-Regular.ttf',
    format: 'woff2',
    mime: 'font/woff2',
    loadSpec: '400 24px HapticPro',
  },
  {
    family: 'HapticPro',
    weight: '800',
    style: 'normal',
    woff2: 'HapticPro-Extrabold.woff2',
    ttf: 'HapticPro-Extrabold.ttf',
    format: 'woff2',
    mime: 'font/woff2',
    loadSpec: '800 24px HapticPro',
  },
  {
    family: 'HapticPro',
    weight: '400',
    style: 'italic',
    woff2: 'Jali_Greek_Variable_Italic.otf',
    format: 'opentype',
    mime: 'font/otf',
    loadSpec: 'italic 400 24px HapticPro',
  },
  {
    family: 'alteredicons',
    weight: 'normal',
    style: 'normal',
    woff2: 'alteredicons.woff2',
    format: 'woff2',
    mime: 'font/woff2',
    loadSpec: '24px alteredicons',
  },
];

export function cleanBase(url: string | undefined, fallback: string): string {
  const trimmed = url?.trim();
  return (trimmed ? trimmed : fallback).replace(/\/+$/, '');
}

const SAFE_URL_SCHEME_RE = /^(?:https?:\/\/|\/|\.\/|\.\.\/)/i;

/**
 * Validates and CSS-escapes a base URL before interpolating it into `@font-face src: url('...')`.
 * Rejects control characters and non-http(s)/non-relative schemes, falling back to `fallback`.
 */
export function sanitizeCssUrl(url: string | undefined, fallback = DEFAULT_ASSETS_BASE): string {
  const cleaned = cleanBase(url, fallback);
  if (/[\u0000-\u001f\u007f]/.test(cleaned) || !SAFE_URL_SCHEME_RE.test(cleaned)) {
    return fallback;
  }
  return cleaned
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

const HTML_ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESC[ch]);
}

export function splitEffectRawLines(text: string): string[] {
  return text.split(/  |\r?\n/);
}

/** Tiny bounded LRU Map that touches entries on read and evicts the least-recently-used key on overflow. */
export class LruMap<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly maxSize: number) {}

  get(key: K): V | undefined {
    const hit = this.map.get(key);
    if (hit === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: K, value: V): void {
    this.map.delete(key);
    if (this.map.size >= this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}
