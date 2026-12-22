import type { CardRenderData } from './types';
import { resolveLocalizedText } from './cdn';
import { escapeHtml, FEAT_COMPLETED_LINE_RE, splitEffectRawLines } from './internal-utils';

export interface TextStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  gold?: boolean;
  reminder?: boolean;
}

export type EffectPart =
  | ({ kind: 'text'; text: string } & TextStyle)
  | { kind: 'icon'; glyph: string; scale: number; title: string; gold?: boolean; reminder?: boolean }
  | { kind: 'number'; glyph: string; text: string; gold?: boolean; reminder?: boolean };

export type EffectLine = EffectPart[];

export const ICONS: Record<string, { glyph: string; scale: number; title: string }> = {
  R: { glyph: '\ue024', scale: 1, title: 'Reserve' },
  J: { glyph: '\ue026', scale: 0.88, title: 'Play' },
  H: { glyph: '\ue023', scale: 0.96, title: 'Hand' },
  T: { glyph: '\ue027', scale: 0.98, title: 'Exhaust' },
  D: { glyph: '\ue029', scale: 1.12, title: 'Discard from Reserve' },
  O: { glyph: '\ue02d', scale: 0.96, title: 'Ocean' },
  M: { glyph: '\ue025', scale: 0.96, title: 'Mountain' },
  V: { glyph: '\ue037', scale: 0.96, title: 'Forest' },
  I: { glyph: '\ue02f', scale: 0.96, title: 'Support ability' },
};

export const PEN_GLYPH = '\ue02e';

/** Official geometric circled digits `0`–`9` and `X` inside `alteredicons.woff2`. */
export const CIRCLED_DIGITS: Record<string, string> = {
  '0': '\ue022',
  '1': '\ue01b',
  '2': '\ue01a',
  '3': '\ue019',
  '4': '\ue020',
  '5': '\ue01c',
  '6': '\ue01e',
  '7': '\ue01d',
  '8': '\ue01f',
  '9': '\ue021',
  X: '\ue02c',
};

const REMINDER_SCALE = 0.87;
const TOKEN_RE = /\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g;

/**
 * Status keywords (`Fleeting`, `Anchored`, `Asleep`) are always printed bold and underlined on
 * official Altered cards across all 5 print locales (EN, FR, ES, DE, IT), whether given as raw
 * API codes (`[FLEETING]`) or localized single-bracket tokens (`[Fugace]`, `[Ancré]`, `[Endormi]`).
 */
const UNDERLINED_KEYWORDS = new Set([
  // Raw API / CardsData codes
  'fleeting',
  'fleeting_char',
  'fleeting_cha_p',
  'anchored',
  'anchored_fs',
  'anchored_cha_p',
  'asleep',
  'asleep_cha_p',
  // FR (incl. gender/number inflections)
  'fugace',
  'fugaces',
  'ancré',
  'ancrée',
  'ancrés',
  'ancrées',
  'endormi',
  'endormie',
  'endormis',
  'endormies',
  // ES
  'fugacidad',
  'anclaje',
  'sueño',
  // DE
  'vergänglich',
  'vergängliche',
  'verankert',
  'schlafend',
  // IT
  'fugaci',
  'ancorato',
  'dormiente',
]);

/** Returns true for status keywords that official Altered cards always print bold and underlined. */
export function isUnderlinedKeyword(keyword: string): boolean {
  return UNDERLINED_KEYWORDS.has(keyword.trim().normalize('NFC').toLowerCase());
}

/** Equivalent character budget added per main ability line beyond 3 when picking the main font size. */
export const EXTRA_MAIN_LINE_CHARS = 36;

/** Equivalent character budget added per support/echo ability line beyond 2. */
export const EXTRA_SUPPORT_LINE_CHARS = 55;

/** Visible length of main effect as Altered-Card-Renderer measures it for frame selection. */
export function rawEffectLength(text: string): number {
  return text
    .replace(/#/g, '')
    .replace(/\{[A-Za-z0-9]\}/g, 'X')
    .replace(/\[\]/g, '')
    .replace(/\r?\n| {2,}/g, ' ')
    .trim().length;
}

/**
 * Splits a Feat (`Prouesse`) card's mainEffect into the main box lines and the `[Completed]` /
 * `[Accomplie]` unlock line(s) that belong in the bottom silver bar of Feat frames.
 */
export function splitFeatCompletedEffect(text: string | null | undefined): { main: string; completed: string } {
  if (!text?.trim()) return { main: '', completed: '' };
  const rawLines = splitEffectRawLines(text);
  const idx = rawLines.findIndex((line) => FEAT_COMPLETED_LINE_RE.test(line));
  if (idx === -1) return { main: text, completed: '' };
  return {
    main: rawLines.slice(0, idx).join('\n').trim(),
    completed: rawLines.slice(idx).join('\n').trim(),
  };
}

export interface EffectLinesOptions {
  icons?: Record<string, { glyph: string; scale: number; title: string }>;
  normalizeEmDash?: boolean;
}

export interface LinesHtmlOptions {
  lineTag?: 'span' | 'p';
  lineClass?: string;
}

/** Parse Altered card effect markup into styled runs per ability line. */
export function effectLines(text: string | null | undefined, opts?: EffectLinesOptions): EffectLine[] {
  if (!text?.trim()) return [];
  const normalized = opts?.normalizeEmDash ? text.replace(/—/g, '-') : text;
  const totalHashes = (normalized.match(/#/g) ?? []).length;
  const allowCrossLineGold = totalHashes >= 2 && totalHashes % 2 === 0;
  const icons = opts?.icons ?? ICONS;
  let gold = false;
  return splitEffectRawLines(normalized)
    .map((raw) => {
      const parsed = parseLine(raw, gold, allowCrossLineGold, icons);
      gold = parsed.gold;
      return parsed.parts;
    })
    .filter((line) => line.some((p) => p.kind !== 'text' || p.text.trim().length > 0));
}

/** Identify top-level parenthesized ranges that carry genuine reminder text (clauses/sentences, not single-token shorthands like `({T})` or `(#gold#)`). */
export function findReminderRanges(line: string): Map<number, number> {
  const ranges = new Map<number, number>();
  let depth = 0;
  let openIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '(') {
      if (depth === 0) openIdx = i;
      depth++;
    } else if (ch === ')' && depth > 0) {
      depth--;
      if (depth === 0 && openIdx !== -1) {
        const stripped = line
          .slice(openIdx + 1, i)
          .replace(/#/g, '')
          .replace(/\[\]/g, ' ')
          .replace(/\[|\]/g, '')
          .replace(/\{[A-Za-z0-9]\}/g, 'X')
          .trim();
        if (/\s/.test(stripped) || stripped.length >= 12) {
          ranges.set(openIdx, i);
        }
        openIdx = -1;
      }
    }
  }
  return ranges;
}

function parseLine(
  line: string,
  initialGold = false,
  allowCrossLineGold = false,
  icons: Record<string, { glyph: string; scale: number; title: string }> = ICONS,
): { parts: EffectLine; gold: boolean } {
  const parts: EffectLine = [];
  const reminderRanges = findReminderRanges(line);
  let italicDepth = 0;
  let reminderEnd = -1;
  let gold = allowCrossLineGold ? initialGold : false;

  const push = (text: string, style: TextStyle = {}): void => {
    if (!text) return;
    const isReminder = reminderEnd !== -1;
    const s: TextStyle = {
      ...style,
      ...(italicDepth > 0 || isReminder ? { italic: true } : {}),
      ...(isReminder ? { reminder: true } : {}),
      ...(gold ? { gold: true } : {}),
    };
    const last = parts[parts.length - 1];
    if (last?.kind === 'text' && sameStyle(last, s)) {
      last.text += text;
    } else {
      parts.push({ kind: 'text', text, ...s });
    }
  };

  let at = 0;
  for (const m of line.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    push(line.slice(at, idx));
    at = idx + m[0].length;
    const [all, link, keyword, code] = m;
    const isReminder = reminderEnd !== -1;
    if (link !== undefined) {
      push(link, { bold: true, underline: true });
    } else if (all === '[]') {
      push(' ');
    } else if (keyword !== undefined) {
      push(keyword, isUnderlinedKeyword(keyword) ? { bold: true, underline: true } : { bold: true });
    } else if (all === '#') {
      if (gold) {
        gold = false;
      } else if (allowCrossLineGold || line.indexOf('#', at) !== -1) {
        gold = true;
      } else {
        push('#');
      }
    } else if (code !== undefined) {
      const upper = code.toUpperCase();
      const icon = icons[upper];
      if (icon) {
        parts.push({
          kind: 'icon',
          ...icon,
          ...(gold ? { gold: true } : {}),
          ...(isReminder ? { reminder: true } : {}),
        });
      } else if (CIRCLED_DIGITS[upper]) {
        parts.push({
          kind: 'number',
          glyph: CIRCLED_DIGITS[upper],
          text: upper,
          ...(gold ? { gold: true } : {}),
          ...(isReminder ? { reminder: true } : {}),
        });
      } else {
        push(code, { bold: true });
      }
    } else if (all === '(') {
      const end = reminderRanges.get(idx);
      if (end !== undefined) {
        reminderEnd = end;
        italicDepth++;
        push('(');
      } else {
        push('(');
        italicDepth++;
      }
    } else {
      if (reminderEnd === idx) {
        push(')');
        italicDepth = Math.max(0, italicDepth - 1);
        reminderEnd = -1;
      } else {
        italicDepth = Math.max(0, italicDepth - 1);
        push(')');
      }
    }
  }
  push(line.slice(at));
  return { parts, gold: allowCrossLineGold ? gold : false };
}

function sameStyle(a: TextStyle, b: TextStyle): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.gold === !!b.gold &&
    !!a.reminder === !!b.reminder
  );
}

function isBulletLine(line: EffectLine): boolean {
  const first = line[0];
  return first?.kind === 'text' && /^\s*•/.test(first.text);
}

export function linesHtml(lines: EffectLine[], opts?: LinesHtmlOptions): string {
  const tag = opts?.lineTag ?? 'span';
  const baseClass = opts?.lineClass ?? (tag === 'span' ? 'ac-card-line' : '');
  return lines
    .map((line) => {
      const cls = baseClass
        ? (isBulletLine(line) ? `${baseClass} is-bullet` : baseClass)
        : '';
      const attr = cls ? ` class="${cls}"` : '';
      return `<${tag}${attr}>${line.map(partHtml).join('')}</${tag}>`;
    })
    .join('');
}

function partHtml(part: EffectPart): string {
  if (part.kind === 'icon') {
    const label = escapeHtml(part.title);
    const cls = ['glyph', part.reminder && 'rem', part.gold && 'gold'].filter(Boolean).join(' ');
    const baseScale = Number(part.scale);
    const scale = Number.isFinite(baseScale)
      ? (part.reminder ? +(baseScale * REMINDER_SCALE).toFixed(3) : baseScale)
      : 1;
    return `<span class="${cls}" role="img" style="font-size:${scale}em" aria-label="${label}" title="${label}">${escapeHtml(part.glyph)}</span>`;
  }
  if (part.kind === 'number') {
    const cls = ['num', part.reminder && 'rem', part.gold && 'gold'].filter(Boolean).join(' ');
    return `<span class="${cls}" role="img" aria-label="${escapeHtml(part.text)}">${escapeHtml(part.glyph)}</span>`;
  }
  const cls = [part.bold && 'b', part.italic && 'i', part.reminder && 'rem', part.underline && 'u', part.gold && 'gold']
    .filter(Boolean)
    .join(' ');
  return `<span${cls ? ` class="${cls}"` : ''}>${escapeHtml(part.text)}</span>`;
}

export function printedLength(lines: EffectLine[]): number {
  const chars = lines.reduce(
    (n, line) => n + line.reduce((m, p) => m + (p.kind === 'text' ? p.text.length : 1), 0),
    0,
  );
  return chars + Math.max(0, lines.length - 1);
}

export function echoText(value: CardRenderData['echoEffect'], locale: string = 'en'): string {
  if (!value) return '';
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => resolveLocalizedText(v, locale)).filter(Boolean).join('  ');
}

export function cardEffects(card: CardRenderData, locale: string = 'en'): { main: EffectLine[]; echo: EffectLine[] } {
  return {
    main: effectLines(resolveLocalizedText(card.mainEffect, locale)),
    echo: effectLines(echoText(card.echoEffect, locale)),
  };
}

function stepSize(length: number, base: number, steps: readonly [number, number][]): number {
  return steps.reduce((size, [from, px]) => (length >= from ? px : size), base);
}

export function effectFontPx(
  length: number,
  lineCount = 1,
  maxBasePx = 31,
  compactNarrow = false,
): number {
  if (compactNarrow) {
    const effective = length + Math.max(0, lineCount - 1) * 18;
    const px = stepSize(effective, 29, [[95, 26], [135, 24], [175, 22], [220, 20], [270, 18]]);
    return Math.min(maxBasePx, px);
  }
  const effective = length + Math.max(0, lineCount - 3) * EXTRA_MAIN_LINE_CHARS;
  const px = stepSize(effective, 31, [[210, 28], [290, 26], [370, 24], [460, 21], [560, 19], [680, 17]]);
  return Math.min(maxBasePx, px);
}

export function supportFontPx(length: number, lineCount = 1): number {
  const effective = length + Math.max(0, lineCount - 2) * EXTRA_SUPPORT_LINE_CHARS;
  return stepSize(effective, 25, [[120, 22], [180, 19], [250, 16], [330, 14]]);
}
