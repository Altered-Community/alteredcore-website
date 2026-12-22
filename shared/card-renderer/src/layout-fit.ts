import { CARD_HEIGHT, CARD_WIDTH } from './frames';
import type { effectLines } from './text';

export const QR_CLEAR_TOP_PCT = 78.2;
const AVG_CHAR_WIDTH_EM = 0.48;

export function cardCqw(px: number): string {
  return `${((px / CARD_WIDTH) * 100).toFixed(3)}cqw`;
}

export function titleFontPx(text: string, isHero = false): number {
  const len = text.length;
  if (isHero) {
    if (len >= 32) return 32;
    if (len >= 24) return 38;
    return 44;
  }
  if (len >= 34) return 26;
  if (len >= 26) return 30;
  return 34;
}

export function typeFontPx(text: string, isHero = false): number {
  const len = text.length;
  if (isHero && len < 22) return 31;
  if (len >= 42) return 21;
  if (len >= 36) return 23;
  if (len >= 31) return 25;
  return 28;
}

export function permanentReminderFontPx(text: string): number {
  const len = text.length;
  if (len >= 105) return 21;
  if (len >= 75) return 23;
  return 25;
}

export function footerFontPx(text: string): number {
  const len = text.length;
  if (len >= 60) return 16;
  if (len >= 50) return 18;
  return 20;
}

export function estimateLinesHeightPct(
  lines: ReturnType<typeof effectLines>,
  px: number,
  startPct: number,
  wideWidthPct: number,
  flavorStr = '',
): number {
  const wideChars = Math.max(12, Math.floor(((wideWidthPct / 100) * CARD_WIDTH) / (px * AVG_CHAR_WIDTH_EM)));
  const narrowChars = Math.max(10, Math.floor((0.64 * CARD_WIDTH) / (px * AVG_CHAR_WIDTH_EM)));
  const lineHeightPct = ((px * 1.2) / CARD_HEIGHT) * 100;
  const paraGapPct = ((px * 0.22) / CARD_HEIGHT) * 100;

  let y = startPct;
  lines.forEach((line, idx) => {
    const len = line.reduce((m, p) => m + (p.kind === 'text' ? p.text.length : 2), 0);
    let remaining = Math.max(1, len);
    while (remaining > 0) {
      const cap = y + lineHeightPct <= QR_CLEAR_TOP_PCT ? wideChars : narrowChars;
      remaining -= cap;
      y += lineHeightPct;
    }
    if (idx < lines.length - 1) y += paraGapPct;
  });

  if (flavorStr) {
    const fPx = px * 0.92;
    const fLinePct = ((fPx * 1.18) / CARD_HEIGHT) * 100;
    const fWide = Math.max(12, Math.floor(((wideWidthPct / 100) * CARD_WIDTH) / (fPx * AVG_CHAR_WIDTH_EM)));
    const fNarrow = Math.max(10, Math.floor((0.64 * CARD_WIDTH) / (fPx * AVG_CHAR_WIDTH_EM)));
    if (lines.length > 0) {
      y += ((px * 0.85) / CARD_HEIGHT) * 100;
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

export function estimateFloatVpadCqw(
  lines: ReturnType<typeof effectLines>,
  px: number,
  boxTop: number,
  boxBottom: number,
  wideWidthPct: number,
  flavorStr = '',
): number {
  const boxH = Math.max(0, boxBottom - boxTop);
  const h0 = estimateLinesHeightPct(lines, px, boxTop, wideWidthPct, flavorStr);
  if (h0 >= boxH) return 0;
  const start1 = boxTop + (boxH - h0) / 2;
  const h1 = estimateLinesHeightPct(lines, px, start1, wideWidthPct, flavorStr);
  const padPct = Math.max(0, (boxH - h1) / 2);
  return padPct * (CARD_HEIGHT / CARD_WIDTH);
}

/** Finds the largest integer font size in `[minPx, maxPx]` that satisfies `fits(px)`. */
function fitFontPx(minPx: number, maxPx: number, fits: (px: number) => boolean): number {
  if (fits(maxPx)) return maxPx;
  let lo = minPx;
  let hi = maxPx - 1;
  let best = minPx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (fits(mid)) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export interface RelayoutCardFaceParams {
  face: HTMLElement;
  effectsEl: HTMLSpanElement | null;
  flavorEl: HTMLSpanElement | null;
  baseEffectPx: number;
  mainLineCount: number;
  isFlexEffects: boolean;
  echoEl: HTMLSpanElement | null;
  baseEchoPx: number;
  measure?: {
    faceWidth: () => number;
    boxHeight: (el: HTMLElement) => number;
    scrollHeight: (el: HTMLElement) => number;
    offsetSpan: (first: HTMLElement, last: HTMLElement) => number;
  };
}

/** Fits main effect text, optional flavor text, QR float vertical centering, and echo text within their boxes. */
export function relayoutCardFace(params: RelayoutCardFaceParams): void {
  const { face, effectsEl, flavorEl, baseEffectPx, mainLineCount, isFlexEffects, echoEl, baseEchoPx, measure } = params;
  const faceWidth = measure ? measure.faceWidth() : face.clientWidth;
  if (!faceWidth) return;

  const boxHeight = (el: HTMLElement) => (measure ? measure.boxHeight(el) : el.clientHeight);
  const scrollH = (el: HTMLElement) => (measure ? measure.scrollHeight(el) : el.scrollHeight);
  const spanOf = (first: HTMLElement, last: HTMLElement) =>
    measure ? measure.offsetSpan(first, last) : Math.max(0, last.offsetTop + last.offsetHeight - first.offsetTop);

  if (effectsEl && baseEffectPx > 0) {
    const boxH = boxHeight(effectsEl);
    if (boxH > 0) {
      let curPx = baseEffectPx;
      effectsEl.style.fontSize = cardCqw(curPx);
      const minMarginPx = Math.max(1, (0.6 / 100) * faceWidth);
      const flavorMarginPx = Math.max(2, (1.1 / 100) * faceWidth);

      if (isFlexEffects) {
        if (flavorEl) flavorEl.classList.add('is-hidden');
        curPx = fitFontPx(13, baseEffectPx, (px) => {
          effectsEl.style.fontSize = cardCqw(px);
          return scrollH(effectsEl) <= boxH + 1;
        });
        effectsEl.style.fontSize = cardCqw(curPx);

        if (flavorEl && (mainLineCount === 0 || curPx === baseEffectPx)) {
          flavorEl.classList.remove('is-hidden');
          const flexLines = Array.from(effectsEl.querySelectorAll<HTMLElement>('.ac-card-line'));
          const firstBlock = flexLines[0] ?? flavorEl;
          const contentSpan = spanOf(firstBlock, flavorEl);
          const overflows = scrollH(effectsEl) > boxH + 1 || (contentSpan > 0 && contentSpan > boxH - flavorMarginPx);
          if (overflows) {
            if (mainLineCount === 0) {
              curPx = fitFontPx(14, curPx, (px) => {
                effectsEl.style.fontSize = cardCqw(px);
                return scrollH(effectsEl) <= boxH + 1 && flavorEl.offsetHeight <= boxH - minMarginPx;
              });
              effectsEl.style.fontSize = cardCqw(curPx);
            } else {
              flavorEl.classList.add('is-hidden');
            }
          }
        }
      } else {
        const vpad = effectsEl.querySelector<HTMLElement>('.ac-card-vpad');
        const lines = Array.from(effectsEl.querySelectorAll<HTMLElement>('.ac-card-line'));
        if (vpad && (lines.length > 0 || flavorEl)) {
          const measureBlocks = (includeFlavor: boolean): number => {
            const first = lines[0] ?? (includeFlavor ? flavorEl : null);
            const last = includeFlavor && flavorEl ? flavorEl : lines[lines.length - 1];
            if (!first || !last) return 0;
            return spanOf(first, last);
          };

          // 1. Fit main ability lines first (never sacrifice gameplay readability for flavor text)
          if (flavorEl) flavorEl.classList.add('is-hidden');
          vpad.style.height = '0px';
          if (lines.length > 0) {
            curPx = fitFontPx(13, baseEffectPx, (px) => {
              effectsEl.style.fontSize = cardCqw(px);
              return measureBlocks(false) <= boxH - minMarginPx;
            });
            effectsEl.style.fontSize = cardCqw(curPx);
          }

          // 2. Show flavor text automatically only when it fits comfortably alongside main lines
          let showFlavor = false;
          if (flavorEl && (lines.length === 0 || curPx === baseEffectPx)) {
            flavorEl.classList.remove('is-hidden');
            if (lines.length === 0) {
              curPx = fitFontPx(14, curPx, (px) => {
                effectsEl.style.fontSize = cardCqw(px);
                return measureBlocks(true) <= boxH - minMarginPx;
              });
              effectsEl.style.fontSize = cardCqw(curPx);
              showFlavor = true;
            } else if (measureBlocks(true) <= boxH - flavorMarginPx) {
              showFlavor = true;
            } else {
              flavorEl.classList.add('is-hidden');
            }
          }

          // 3. Convergent vertical centering around the fixed QR right-float cutout
          const centerVisible = (withFlavor: boolean): boolean => {
            const opticalBiasPx = (0.15 / 100) * faceWidth;
            vpad.style.height = '0px';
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
            vpad.style.height = `${((pad / faceWidth) * 100).toFixed(3)}cqw`;
            return true;
          };

          if (!centerVisible(showFlavor) && flavorEl) {
            flavorEl.classList.add('is-hidden');
            centerVisible(false);
          }
        }
      }
    }
  }

  if (echoEl && baseEchoPx > 0) {
    const echoH = boxHeight(echoEl);
    if (echoH > 0) {
      const curEchoPx = fitFontPx(10, baseEchoPx, (px) => {
        echoEl.style.fontSize = cardCqw(px);
        return scrollH(echoEl) <= echoH + 1;
      });
      echoEl.style.fontSize = cardCqw(curEchoPx);
    }
  }
}
