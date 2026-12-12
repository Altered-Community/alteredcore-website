import qrcode from 'qrcode-generator';
import { cardLocale } from '../../../core/i18n/locale.service';
import { localizedText, type Card } from '../card-models';
import { echoText, effectLines } from '../card-text';

/**
 * Layout of a unique character card, from the Altered-Card-Renderer configuration
 * (`cdn.alteredcore.org/forge/config/*.json`): positions in % of the 744 × 1039 card, font sizes
 * in px of that card, so `px / 7.44` gives `cqw`.
 */
export type UniqueFrame = 'T1' | 'T2' | 'T3' | 'T4';
export type BiomeVariant = 'zero' | 'small' | 'normal' | 'best';

export const CARD_WIDTH = 744;

/** First-line centre of the main text for each frame (`framedata.json`, `char_u_N.effects.y`). */
export const EFFECT_Y: Record<UniqueFrame, number> = { T1: 65.5, T2: 58, T3: 73, T4: 65 };

/** Number of main ability lines from which tall frames (T2/T4) are always used. */
export const MAIN_LONG_LINE_THRESHOLD = 4;

/** Equivalent character budget added per main ability line beyond 3 when picking the main font size. */
export const EXTRA_MAIN_LINE_CHARS = 65;

/** Raw text length as the renderer counts it: an icon is one character, `[]` nothing. */
export function rawEffectLength(text: string): number {
  return text
    .replace(/\{[A-Za-z0-9]\}/g, 'X')
    .replace(/\[\]/g, '')
    .replace(/\r?\n| {2,}/g, ' ')
    .trim().length;
}

/** T1/T2 carry a support ability box, T2/T4 leave room for 200+ characters or 4+ lines of main text. */
export function uniqueFrame(card: Card): UniqueFrame {
  const main = localizedText(card.mainEffect, cardLocale());
  const long = rawEffectLength(main) >= 200 || effectLines(main).length >= MAIN_LONG_LINE_THRESHOLD;
  const support = !!echoText(card.echoEffect);
  if (support) return long ? 'T2' : 'T1';
  return long ? 'T4' : 'T3';
}

/** zero; best = the only highest of 2+ non-zero; small = the only lowest when none is zero. */
export function biomeVariants(values: number[]): BiomeVariant[] {
  const nonZero = values.filter((v) => v > 0);
  const max = Math.max(...values);
  const min = nonZero.length ? Math.min(...nonZero) : null;
  const allNonZero = values.every((v) => v > 0);
  return values.map((v) => {
    if (v === 0) return 'zero';
    if (v === max && values.filter((x) => x === max).length === 1 && nonZero.length >= 2) return 'best';
    if (v === min && nonZero.filter((x) => x === min).length === 1 && allNonZero) return 'small';
    return 'normal';
  });
}

/**
 * Main text size (px on the card) by printed length (`elements.json`, `effects.fontSizeByLength`).
 * Cards with 4+ main ability lines add `EXTRA_MAIN_LINE_CHARS` per extra line so forced line breaks
 * stay clear of the support box (T2) and footer (T4); extreme lengths step down to 17 / 15 px.
 */
export function effectFontPx(length: number, lineCount = 1): number {
  const effective = length + Math.max(0, lineCount - 3) * EXTRA_MAIN_LINE_CHARS;
  return stepSize(effective, 31, [[180, 28], [250, 25], [330, 22], [420, 19], [520, 17], [640, 15]]);
}

/** Support text size (px on the card), `discardEffects.fontSizeByLength`. */
export function supportFontPx(length: number): number {
  return stepSize(length, 25, [[120, 22], [180, 19], [250, 16]]);
}

function stepSize(length: number, base: number, steps: [number, number][]): number {
  return steps.reduce((size, [from, px]) => (length >= from ? px : size), base);
}

export function cqw(px: number): number {
  return Math.round((px / CARD_WIDTH) * 10000) / 100;
}

export type QrVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/** Byte capacity of QR versions 1–10 at correction level M. */
const QR_M_BYTES = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
const utf8Encoder = new TextEncoder();

/** Maximum cached QR SVG paths (LRU). */
export const QR_CACHE_MAX = 500;

/**
 * Version QRCode.js picks on the Altered site: it counts 3 bytes more than the text (a UTF-8 BOM
 * check that is always true), so a 24-character reference gets version 3, not 2.
 */
export function qrVersion(text: string): QrVersion {
  const bytes = utf8Encoder.encode(text).length;
  const i = QR_M_BYTES.findIndex((max) => bytes + 3 <= max);
  return (i === -1 ? 10 : i + 1) as QrVersion;
}

export interface QrModules {
  size: number;
  /** SVG path of horizontal runs. Same pixels as one rect per module, much shorter. */
  path: string;
}

const qrCache = new Map<string, QrModules>();
const EMPTY_QR: QrModules = { size: 0, path: '' };

/**
 * QR for a unique reference (error correction M, no quiet zone). LRU-cached: a reference does not
 * change, and Aperçu remounts cards that were already drawn in the list. Returns `{ size: 0, path: '' }`
 * when the input overflows version 10 capacity.
 */
export function qrModules(reference: string): QrModules {
  const hit = qrCache.get(reference);
  if (hit) {
    qrCache.delete(reference);
    qrCache.set(reference, hit);
    return hit;
  }
  let code: ReturnType<typeof qrcode>;
  try {
    code = qrcode(qrVersion(reference), 'M');
    code.addData(reference);
    code.make();
  } catch {
    return EMPTY_QR;
  }
  const n = code.getModuleCount();
  let path = '';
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
  if (qrCache.size >= QR_CACHE_MAX) {
    const oldest = qrCache.keys().next().value;
    if (oldest !== undefined) qrCache.delete(oldest);
  }
  qrCache.set(reference, value);
  return value;
}

/** « Personnage - Soldat, Animal » (`cardType` value of the renderer mapping). */
export function typeLine(card: Card): string {
  const type = localizedText(card.cardType?.name, cardLocale());
  const subs = (card.cardSubTypes ?? []).map((s) => localizedText(s.name, cardLocale())).filter(Boolean).join(', ');
  return subs ? `${type} - ${subs}` : type;
}

/** Collector number, or one derived from the reference like the renderer does. */
export function collectorNumber(card: Card): string {
  if (card.collectorNumberFormatedId) return card.collectorNumberFormatedId;
  const parts = card.reference.split('_');
  const collector = parts.length >= 6 ? parts.slice(3).join('-') : card.reference;
  return card.set?.code ? `${card.set.code}-${collector}` : collector;
}
