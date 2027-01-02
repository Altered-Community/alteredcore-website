// After changing the comparison, run scripts/generate-official-gold.mjs again (see CONTRIBUTING.md).
import { resolveLocalizedText } from './cdn';
import { FRAME_LAYOUTS, resolveRarityRef, selectFrameType } from './frames';
import { splitEffectRawLines } from './internal-utils';
import { OFFICIAL_GOLD } from './official-gold';
import { echoText, findReminderRanges, splitFeatCompletedEffect } from './text';
import type { CardRenderData } from './types';

const MIN_FUZZY_LINE_RATIO = 0.35;
const HASH_WRAPPED_RE = /^#.+#$/;
const TOKEN_RE = /\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g;
const LEADING_PREFIX_RE = /^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i;
const PUNCT_ONLY_RE = /^[.,;:!?—]+$/;
const CLOSING_PUNCT_RE = /^[.!?,]+$/;
const KEYWORD_RE = /^\[.+\]$/;
const WORD_RE = /^\p{L}{4,}$/u;
/** `mettez` → `[vous pouvez] mettre` is a new wording, not an agreement. */
const INFINITIVE_RE = /(?:er|ir|re)$/;
const IMPERATIVE_RE = /ez$/;
/**
 * Verbs that move a card. When only the destination changes (`Return … to hand` → `Send … to Reserve`), the verb
 * follows from it and is not printed in gold.
 */
const MOVE_VERB_RE = /^(?:returns?|sends?|r?envoyez|r?envoyer|r?envoie|devuelve|envía|tornare|manda)$/;
/** A place a card can go to, and the short words that open it: `to Reserve`, `a la reserva`, `in die Reserve`. */
const PLACE_RE = /^(?:reserve|réserve|reserva|riserva|hand|main|mano|deck|mazo|mazzo|mana)$/i;
const PLACE_LINK_RE = /^(?:to|en|dans|votre|a|la|in|die|nella)$/i;
/** A quantity: digits, `{4}`, `5+`, or a number word in one of the 5 print locales. */
const QUANTITY_RE =
  /^(?:\{[0-9x]\}|\d+\+?|one|two|three|four|five|six|seven|eight|nine|ten|un|une|deux|trois|quatre|cinq|sept|huit|neuf|dix|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|due|tre|quattro|cinque|sei|sette|otto|nove)$/i;
/** Words that complete a quantity: `{4} or less`, `{2} de moins`, `{3} o más`. */
const QUANTITY_LINK_RE = /^(?:or|ou|o|oder|de|di|en|in)$/i;
const QUANTITY_BOUND_RE = /^(?:less|more|moins|plus|menos|más|weniger|mehr|meno|più)$/i;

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

/**
 * Same word up to agreement or conjugation (`ciblé`/`ciblés`, `sacrifiez`/`sacrifie`, `return`/`send`).
 * Equinox does not print these in gold: they only follow from the actual change.
 */
function isSameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (!WORD_RE.test(a) || !WORD_RE.test(b)) return false;
  if ((IMPERATIVE_RE.test(a) && INFINITIVE_RE.test(b)) || (INFINITIVE_RE.test(a) && IMPERATIVE_RE.test(b))) return false;
  if (MOVE_VERB_RE.test(a) && MOVE_VERB_RE.test(b)) return true;
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  return k >= 4 && a.length - k <= 2 && b.length - k <= 2;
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

/**
 * A changed quantity is printed in gold with what it counts: the whole `[Scout] {4}`, `{4} or less`, `3 boosts`.
 * `words` are the non-space tokens of the line, `indices` their positions in `isDiff`.
 */
function extendQuantities(words: string[], indices: number[], isDiff: boolean[]): void {
  for (let pos = 0; pos < words.length; pos++) {
    if (!isDiff[indices[pos]] || !QUANTITY_RE.test(words[pos])) continue;
    if (pos > 0 && KEYWORD_RE.test(words[pos - 1])) isDiff[indices[pos - 1]] = true;
    const next = words[pos + 1];
    if (next === undefined) continue;
    if (QUANTITY_BOUND_RE.test(next)) {
      isDiff[indices[pos + 1]] = true;
    } else if (QUANTITY_LINK_RE.test(next) && QUANTITY_BOUND_RE.test(words[pos + 2] ?? '')) {
      isDiff[indices[pos + 1]] = true;
      isDiff[indices[pos + 2]] = true;
    } else if (WORD_RE.test(next)) {
      isDiff[indices[pos + 1]] = true;
    }
  }
}

/** Characters that carry gold offsets: the line without reminders nor spaces. */
export function goldBody(line: string): string {
  return stripReminders(line).replace(/\s+/g, '');
}

/**
 * Key of a Rare line in `OFFICIAL_GOLD`: FNV-1a (32 bits) of its {@link goldBody}. The Common slot is part of the key of
 * a line that is not marked the same way on every card.
 */
export function goldKey(body: string, commonSlot?: string): string {
  let h = 0x811c9dc5;
  for (const ch of normalizeToken(commonSlot === undefined ? body : `${body}|${goldBody(commonSlot)}`)) {
    h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

let officialGold: Map<string, number[]> | null = null;

function officialGoldOffsets(body: string, commonSlot: string): number[] | undefined {
  officialGold ??= new Map(
    OFFICIAL_GOLD.split(' ')
      .filter(Boolean)
      .map((entry) => {
        const [key, offsets] = entry.split(':');
        return [key, offsets ? offsets.split(',').map((n) => parseInt(n, 36)) : []];
      }),
  );
  const offsets = officialGold.get(goldKey(body, commonSlot)) ?? officialGold.get(goldKey(body));
  return offsets && (offsets.at(-1) ?? 0) <= body.length ? offsets : undefined;
}

/** Wraps the `[start, end, start, end, …]` ranges (offsets in {@link goldBody}) of a line with `#`. */
function wrapGoldOffsets(line: string, offsets: number[]): string {
  let out = '';
  let pos = 0;
  let next = 0;
  for (const seg of splitReminderSegments(line)) {
    if (seg.isReminder) {
      // A reminder is never gold: close the run before it, reopen it after.
      out += next % 2 ? `#${seg.text}#` : seg.text;
      continue;
    }
    for (const ch of seg.text) {
      if (/\s/.test(ch)) {
        out += ch;
        continue;
      }
      if (next % 2 === 0 && pos === offsets[next]) {
        out += '#';
        next++;
      }
      out += ch;
      pos += ch.length;
      if (next % 2 === 1 && pos === offsets[next]) {
        out += '#';
        next++;
      }
    }
  }
  return out;
}

function highlightSingleLine(commonLine: string | null, rareLine: string, commonSlot: string): string {
  if (!rareLine.trim() || rareLine.includes('#')) return rareLine;

  const official = officialGoldOffsets(goldBody(rareLine), commonSlot);
  // A line newly added on the Rare (absent from the Common) can never legitimately be suppressed to zero gold;
  // empty OFFICIAL_GOLD entries come from CardsData v6 missing/cross-line `#` marks or global-key collisions.
  if (official && (commonLine !== null || official.length > 0)) return wrapGoldOffsets(rareLine, official);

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
      dp[i][j] = isSameWord(commonTokens[i], rareNorm[j])
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const matchedRare = new Array<boolean>(bodyTokens.length).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < mCount) {
    if (isSameWord(commonTokens[i], rareNorm[j])) {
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

  extendQuantities(wordIndices.map((idx) => bodyTokens[idx].text), wordIndices, isDiff);

  // The preposition is part of a changed destination: `to Reserve`, `a la reserva`.
  for (let pos = 1; pos < wordIndices.length; pos++) {
    const idx = wordIndices[pos];
    if (!isDiff[idx] || !PLACE_RE.test(bodyTokens[idx].text)) continue;
    for (let k = pos - 1; k >= 0 && PLACE_LINK_RE.test(bodyTokens[wordIndices[k]].text); k--) {
      if (bodyTokens[wordIndices[k]].segIndex !== bodyTokens[idx].segIndex) break;
      isDiff[wordIndices[k]] = true;
    }
  }

  // Punctuation closing a highlighted phrase is printed in the same colour.
  for (let pos = 1; pos < wordIndices.length; pos++) {
    const idx = wordIndices[pos];
    const prevIdx = wordIndices[pos - 1];
    if (
      !isDiff[idx] &&
      isDiff[prevIdx] &&
      bodyTokens[idx].segIndex === bodyTokens[prevIdx].segIndex &&
      CLOSING_PUNCT_RE.test(bodyTokens[idx].text)
    ) {
      isDiff[idx] = true;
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
 *
 * Lines known to be printed otherwise than this comparison guesses take their zones from `OFFICIAL_GOLD`.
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
      return highlightSingleLine(ci !== undefined ? commonLines[ci] : null, rl, commonLines.join('\n'));
    })
    .join('\n');
}

/** A piece of a `#…#`-marked line, as the admin marks it: a word, a keyword, an icon, a punctuation mark or spaces. */
export interface GoldToken {
  text: string;
  gold: boolean;
  /** Spaces and rules reminders are never gold on their own. */
  markable: boolean;
}

// Finer than TOKEN_RE (`l'` and `ennemi` are marked apart), and it covers every character.
const GOLD_TOKEN_RE = /\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s[\]{}.,;:!?—•()'’]+['’]?|\s+|[\s\S]/g;

interface MarkedText {
  plain: string;
  /** Whether each character of `plain` is gold. */
  gold: boolean[];
}

function readMarks(marked: string): MarkedText {
  let plain = '';
  let on = false;
  const gold: boolean[] = [];
  for (let i = 0; i < marked.length; i++) {
    if (marked[i] === '#') {
      on = !on;
      continue;
    }
    plain += marked[i];
    gold.push(on);
  }
  return { plain, gold };
}

function writeMarks(pieces: Iterable<{ text: string; gold: boolean }>): string {
  let out = '';
  let spaces = '';
  let open = false;
  for (const { text, gold } of pieces) {
    if (isWhitespaceOnly(text)) {
      spaces += text;
      continue;
    }
    if (open && !gold) {
      out += '#';
      open = false;
    }
    out += spaces;
    spaces = '';
    if (!open && gold) {
      out += '#';
      open = true;
    }
    out += text;
  }
  return `${out}${open ? '#' : ''}${spaces}`;
}

/** Splits a `#…#`-marked text into the pieces an editor lets toggle; {@link markGoldTokens} puts them back together. */
export function goldTokens(marked: string): GoldToken[] {
  const { plain, gold } = readMarks(marked);
  const reminders = findReminderRanges(plain);
  const out: GoldToken[] = [];
  let reminderEnd = -1;
  for (const m of plain.matchAll(GOLD_TOKEN_RE)) {
    const space = isWhitespaceOnly(m[0]);
    // A zone that starts or ends inside a word splits it.
    for (let from = 0, to = 1; to <= m[0].length; to++) {
      if (to < m[0].length && (space || gold[m.index + to] === gold[m.index + from])) continue;
      reminderEnd = Math.max(reminderEnd, reminders.get(m.index + from) ?? -1);
      const markable = !space && m.index + from > reminderEnd;
      out.push({ text: m[0].slice(from, to), gold: markable && gold[m.index + from], markable });
      from = to;
    }
  }
  return out;
}

export function markGoldTokens(tokens: readonly GoldToken[]): string {
  return writeMarks(tokens);
}

/** Gold flags of the {@link goldBody} characters of each marked line, by body. */
function manualGoldByBody(manual: string): Map<string, boolean[]> {
  const out = new Map<string, boolean[]>();
  let open = false;
  for (const raw of splitEffectRawLines(manual)) {
    const { plain, gold } = readMarks(open ? `#${raw}` : raw);
    if ((raw.split('#').length - 1) % 2 === 1) open = !open;
    const flags: boolean[] = [];
    let pos = 0;
    for (const seg of splitReminderSegments(plain)) {
      for (let i = 0; i < seg.text.length; i++, pos++) {
        if (!seg.isReminder && !/\s/.test(seg.text[i])) flags.push(gold[pos]);
      }
    }
    const body = goldBody(plain);
    if (body && !out.has(body)) out.set(body, flags);
  }
  return out;
}

/**
 * Replaces the gold zones of the lines an admin marked by hand. `manual` holds these lines with their `#…#` marks, one
 * per line; one without any mark has no gold. Spaces and reminders do not matter, and a line whose text has changed
 * since it was marked keeps its automatic zones.
 */
export function applyManualGold(slot: string, manual: string | null | undefined): string {
  if (!slot.trim() || !manual?.trim()) return slot;
  const marks = manualGoldByBody(manual);
  return splitSlotLines(slot)
    .map((line) => {
      const plain = line.replaceAll('#', '');
      const flags = marks.get(goldBody(plain));
      if (!flags) return line;
      let pos = 0;
      return writeMarks(
        splitReminderSegments(plain).flatMap((seg) =>
          seg.isReminder
            ? [{ text: seg.text, gold: false }]
            : seg.text.split('').map((text) => ({ text, gold: !/\s/.test(text) && flags[pos++] })),
        ),
      );
    })
    .join('\n');
}

/**
 * The main and echo texts a card prints, one ability per line, with `#…#` around the gold zones of a Rare: found by
 * comparing with `commonCard`, then replaced by the ones set by hand (`goldText`).
 */
export function markedEffectTexts(
  card: CardRenderData,
  locale: string,
  commonCard?: CardRenderData | null,
): { main: string; echo: string } {
  const isFeat = FRAME_LAYOUTS[selectFrameType(card, locale)].category === 'feat';
  const textsOf = (source: CardRenderData): { main: string; echo: string } => {
    const main = resolveLocalizedText(source.mainEffect, locale);
    const echo = echoText(source.echoEffect, locale);
    if (!isFeat || echo.trim()) return { main, echo };
    const split = splitFeatCompletedEffect(main);
    return split.completed ? { main: split.main, echo: split.completed } : { main, echo };
  };

  const texts = textsOf(card);
  if (resolveRarityRef(card) !== 'RARE') return texts;
  if (commonCard) {
    const common = textsOf(commonCard);
    texts.main = highlightRareEffectDiff(common.main, texts.main);
    texts.echo = highlightRareEffectDiff(common.echo, texts.echo);
  }
  const manual = resolveLocalizedText(card.goldText, locale);
  return { main: applyManualGold(texts.main, manual), echo: applyManualGold(texts.echo, manual) };
}
