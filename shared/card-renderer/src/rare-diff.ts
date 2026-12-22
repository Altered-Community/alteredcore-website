import { resolveRarityRef } from './frames';
import { splitEffectRawLines } from './internal-utils';
import { findReminderRanges } from './text';
import type { CardRenderData } from './types';

const MIN_FUZZY_LINE_RATIO = 0.35;
const HASH_WRAPPED_RE = /^#.+#$/;
const TOKEN_RE = /\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g;
const LEADING_PREFIX_RE = /^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i;
const PUNCT_ONLY_RE = /^[.,;:!?—]+$/;
const SENTENCE_END_PUNCT_RE = /^[.!?]+$/;

export interface RareStatDiffs {
  mainCost: boolean;
  recallCost: boolean;
  forest: boolean;
  mountain: boolean;
  ocean: boolean;
}

/** True when a formatted display stat string is wrapped in Equinox's `#...#` Rare-divergence markers. */
export function isRareDiffMarked(value: unknown): boolean {
  return typeof value === 'string' && HASH_WRAPPED_RE.test(value.trim());
}

/** Strips outer `#...#` Rare-divergence markers from a formatted stat string. */
export function stripRareDiffMarker(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().replace(/^#(.+)#$/, '$1');
}

function numericStat(display: number | string | null | undefined, direct: number | null | undefined): number | null {
  if (display !== undefined && display !== null && display !== '') {
    const n = Number(stripRareDiffMarker(display));
    if (Number.isFinite(n)) return Math.round(n);
  }
  if (direct !== undefined && direct !== null && Number.isFinite(Number(direct))) {
    return Math.round(Number(direct));
  }
  return null;
}

/**
 * Determines which cost and biome numbers should be rendered in Rare-divergence gold (`#f6cc64`).
 * Honors explicit `#...#` markers in `displayCosts` / `displayPowers` AND optional comparison
 * against the family's `commonCard` (for live Card Forge previews & exports).
 */
export function resolveRareStatDiffs(
  card: CardRenderData,
  commonCard?: CardRenderData | null,
): RareStatDiffs {
  if (resolveRarityRef(card) !== 'RARE') {
    return { mainCost: false, recallCost: false, forest: false, mountain: false, ocean: false };
  }

  const statDiffs = (
    marked: boolean,
    rareVal: number | null,
    commonVal: number | null,
    nullMeansZero = false,
  ): boolean => {
    if (marked) return true;
    if (!commonCard || rareVal === null) return false;
    const baseline = commonVal === null && nullMeansZero ? 0 : commonVal;
    return rareVal !== baseline;
  };
  const isCharacter = (card.cardType?.reference ?? '').trim().toUpperCase() === 'CHARACTER';

  return {
    mainCost: statDiffs(
      isRareDiffMarked(card.displayCosts?.main),
      numericStat(card.displayCosts?.main, card.mainCost),
      commonCard ? numericStat(commonCard.displayCosts?.main, commonCard.mainCost) : null,
    ),
    recallCost: statDiffs(
      isRareDiffMarked(card.displayCosts?.recall),
      numericStat(card.displayCosts?.recall, card.recallCost),
      commonCard ? numericStat(commonCard.displayCosts?.recall, commonCard.recallCost) : null,
    ),
    forest: statDiffs(
      isRareDiffMarked(card.displayPowers?.forest),
      numericStat(card.displayPowers?.forest, card.forestPower),
      commonCard ? numericStat(commonCard.displayPowers?.forest, commonCard.forestPower) : null,
      isCharacter,
    ),
    mountain: statDiffs(
      isRareDiffMarked(card.displayPowers?.mountain),
      numericStat(card.displayPowers?.mountain, card.mountainPower),
      commonCard ? numericStat(commonCard.displayPowers?.mountain, commonCard.mountainPower) : null,
      isCharacter,
    ),
    ocean: statDiffs(
      isRareDiffMarked(card.displayPowers?.ocean),
      numericStat(card.displayPowers?.ocean, card.oceanPower),
      commonCard ? numericStat(commonCard.displayPowers?.ocean, commonCard.oceanPower) : null,
      isCharacter,
    ),
  };
}

function splitSlotLines(text: string | null | undefined): string[] {
  if (!text?.trim()) return [];
  return splitEffectRawLines(text)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function stripReminders(text: string): string {
  if (!text.trim()) return '';
  return splitReminderSegments(text)
    .filter((seg) => !seg.isReminder)
    .map((seg) => seg.text)
    .join('')
    .trim();
}

function splitReminderSegments(line: string): Array<{ isReminder: boolean; text: string }> {
  const ranges = findReminderRanges(line);
  if (ranges.size === 0) return line ? [{ isReminder: false, text: line }] : [];
  const out: Array<{ isReminder: boolean; text: string }> = [];
  let pos = 0;
  for (const [openIdx, closeIdx] of [...ranges.entries()].sort((a, b) => a[0] - b[0])) {
    if (openIdx < pos) continue;
    if (openIdx > pos) out.push({ isReminder: false, text: line.slice(pos, openIdx) });
    out.push({ isReminder: true, text: line.slice(openIdx, closeIdx + 1) });
    pos = closeIdx + 1;
  }
  if (pos < line.length) out.push({ isReminder: false, text: line.slice(pos) });
  return out;
}

function isWhitespaceOnly(text: string): boolean {
  return /^\s+$/.test(text);
}

function normalizeToken(token: string): string {
  return token.replace(/\u00a0/g, ' ').replace(/’/g, "'").toLowerCase();
}

function normalizePrefix(prefix: string): string {
  return prefix.trim().replace(/^\[+|\]+$/g, '').toUpperCase();
}

function nonSpaceNormTokens(body: string): string[] {
  if (!body.trim()) return [];
  const out: string[] = [];
  for (const m of body.matchAll(TOKEN_RE)) {
    if (!isWhitespaceOnly(m[0])) out.push(normalizeToken(m[0]));
  }
  return out;
}

function lcsLength(a: string[], b: string[]): number {
  const dp = new Array<number>(b.length + 1).fill(0);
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

function wrapNonSpace(text: string): string {
  let start = 0;
  while (start < text.length && /\s/.test(text[start])) start++;
  let end = text.length;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return text;
  return `${text.slice(0, start)}#${text.slice(start, end)}#${text.slice(end)}`;
}

function highlightSingleLine(commonLine: string | null, rareLine: string): string {
  if (!rareLine.trim() || rareLine.includes('#')) return rareLine;

  const segments = splitReminderSegments(rareLine);
  if (commonLine === null) {
    return segments.map((s) => (s.isReminder ? s.text : wrapNonSpace(s.text))).join('');
  }

  const commonTokens = nonSpaceNormTokens(stripReminders(commonLine));
  const bodyTokens: Array<{ segIndex: number; text: string; isSpace: boolean }> = [];
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].isReminder) continue;
    for (const m of segments[s].text.matchAll(TOKEN_RE)) {
      bodyTokens.push({ segIndex: s, text: m[0], isSpace: isWhitespaceOnly(m[0]) });
    }
  }

  const wordIndices: number[] = [];
  for (let i = 0; i < bodyTokens.length; i++) {
    if (!bodyTokens[i].isSpace) wordIndices.push(i);
  }
  if (wordIndices.length === 0) return rareLine;
  if (commonTokens.length === 0) {
    return segments.map((s) => (s.isReminder ? s.text : wrapNonSpace(s.text))).join('');
  }

  const n = commonTokens.length;
  const mCount = wordIndices.length;
  const rareNorm = wordIndices.map((idx) => normalizeToken(bodyTokens[idx].text));

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(mCount + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = mCount - 1; j >= 0; j--) {
      dp[i][j] = commonTokens[i] === rareNorm[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const matchedRare = new Array<boolean>(bodyTokens.length).fill(false);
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

  const isDiff = new Array<boolean>(bodyTokens.length).fill(false);
  for (const idx of wordIndices) {
    isDiff[idx] = !matchedRare[idx];
  }

  // Smooth isolated tiny unchanged islands (<= 3 chars or punctuation) strictly between two diff tokens.
  for (let pos = 1; pos < wordIndices.length - 1; pos++) {
    const idx = wordIndices[pos];
    const prevIdx = wordIndices[pos - 1];
    const nextIdx = wordIndices[pos + 1];
    if (
      !isDiff[idx] &&
      isDiff[prevIdx] &&
      isDiff[nextIdx] &&
      bodyTokens[idx].segIndex === bodyTokens[prevIdx].segIndex &&
      bodyTokens[idx].segIndex === bodyTokens[nextIdx].segIndex
    ) {
      const tok = bodyTokens[idx].text;
      if (tok.length <= 3 || PUNCT_ONLY_RE.test(tok)) {
        isDiff[idx] = true;
      }
    }
  }

  // Absorb trailing sentence-ending punctuation when everything before it (except optional leading trigger) is highlighted.
  if (wordIndices.length > 1) {
    const lastIdx = wordIndices[wordIndices.length - 1];
    const prevIdx = wordIndices[wordIndices.length - 2];
    if (
      !isDiff[lastIdx] &&
      isDiff[prevIdx] &&
      bodyTokens[lastIdx].segIndex === bodyTokens[prevIdx].segIndex &&
      SENTENCE_END_PUNCT_RE.test(bodyTokens[lastIdx].text)
    ) {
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

  // Bridge spaces between adjacent diff tokens inside the same segment.
  for (let k = 1; k < bodyTokens.length - 1; k++) {
    if (
      bodyTokens[k].isSpace &&
      isDiff[k - 1] &&
      isDiff[k + 1] &&
      bodyTokens[k].segIndex === bodyTokens[k - 1].segIndex &&
      bodyTokens[k].segIndex === bodyTokens[k + 1].segIndex
    ) {
      isDiff[k] = true;
    }
  }

  const out: string[] = [];
  let tokPos = 0;
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].isReminder) {
      out.push(segments[s].text);
      continue;
    }
    let inHighlight = false;
    while (tokPos < bodyTokens.length && bodyTokens[tokPos].segIndex === s) {
      if (isDiff[tokPos] && !inHighlight) {
        out.push('#');
        inHighlight = true;
      } else if (!isDiff[tokPos] && inHighlight) {
        out.push('#');
        inHighlight = false;
      }
      out.push(bodyTokens[tokPos].text);
      tokPos++;
    }
    if (inHighlight) out.push('#');
  }
  return out.join('');
}

/**
 * Highlights divergences in a Rare card's effect slot relative to the family's Common card slot
 * using Equinox's `#...#` markup. Already-marked inputs (`#`) are returned unchanged, and
 * parenthetical rules reminders `(…)` are never highlighted.
 */
export function highlightRareEffectDiff(
  commonSlot: string | null | undefined,
  rareSlot: string | null | undefined,
): string {
  if (!rareSlot?.trim()) return rareSlot ?? '';
  if (rareSlot.includes('#')) return rareSlot;

  const commonLines = splitSlotLines(commonSlot);
  const rareLines = splitSlotLines(rareSlot);
  if (rareLines.length === 0) return rareSlot;

  const commonBodies = commonLines.map(stripReminders);
  const rareBodies = rareLines.map(stripReminders);
  const commonNorms = commonBodies.map(nonSpaceNormTokens);
  const rareNorms = rareBodies.map(nonSpaceNormTokens);

  const usedCommon = new Set<number>();
  const matched = new Map<number, number>();

  // 1. Exact matches
  for (let ri = 0; ri < rareNorms.length; ri++) {
    for (let ci = 0; ci < commonNorms.length; ci++) {
      if (usedCommon.has(ci)) continue;
      if (
        rareNorms[ri].length === commonNorms[ci].length &&
        rareNorms[ri].every((t, k) => t === commonNorms[ci][k])
      ) {
        matched.set(ri, ci);
        usedCommon.add(ci);
        break;
      }
    }
  }

  // 2. Highest LCS similarity matches (>= 0.35)
  const candidates: Array<{ ratio: number; ri: number; ci: number }> = [];
  for (let ri = 0; ri < rareNorms.length; ri++) {
    if (matched.has(ri)) continue;
    for (let ci = 0; ci < commonNorms.length; ci++) {
      if (usedCommon.has(ci)) continue;
      const denom = commonNorms[ci].length + rareNorms[ri].length;
      if (denom === 0) continue;
      const ratio = (2 * lcsLength(commonNorms[ci], rareNorms[ri])) / denom;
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

  // 3. Same leading trigger icon / feat prefix on remaining unmatched lines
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

  return rareLines
    .map((rl, ri) => {
      const ci = matched.get(ri);
      return highlightSingleLine(ci !== undefined ? commonLines[ci] : null, rl);
    })
    .join('\n');
}
