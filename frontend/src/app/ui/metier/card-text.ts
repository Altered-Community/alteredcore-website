import { isUnderlinedKeyword } from '@ac/card-renderer/text';
import { cardLocale } from '../../core/i18n/locale.service';
import type { RichPart } from '../fields/types';
import { localizedText, type Card } from './card-models';

export type { RichPart };

export interface TextStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  gold?: boolean;
  reminder?: boolean;
}

export type EffectPart =
  | ({ kind: 'text'; text: string } & TextStyle)
  /** A glyph of the `alteredicons` font; `scale` is relative to the text size. */
  | { kind: 'icon'; glyph: string; scale: number; title: string; gold?: boolean; reminder?: boolean }
  /** `{2}` or `{X}` cost symbols, printed as geometric `alteredicons` circled glyphs. */
  | { kind: 'number'; glyph: string; text: string; gold?: boolean; reminder?: boolean };

/** `{D}`, `[Fugace]`, `{2}` of a one-line text as rich runs, and its plain reading (searched, sorted, read aloud). */
export function richText(text: string): { rich: RichPart[] | undefined; plain: string } {
  const parts = effectLines(text).flatMap((line, i) => (i ? [{ kind: 'text', text: ' ' } as EffectPart, ...line] : line));
  const rich: RichPart[] = parts.map((p) => {
    if (p.kind === 'icon') return { glyph: p.glyph, title: p.title, scale: p.scale };
    if (p.kind === 'number') return { glyph: p.glyph, title: p.text, scale: 1.04 };
    return p.bold ? { text: p.text, bold: true } : { text: p.text };
  });
  const plain = parts
    .map((p) => (p.kind === 'text' ? p.text : p.kind === 'number' ? p.text : p.title.length > 1 ? p.title : ''))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const plainOnly = parts.every((p) => p.kind === 'text' && !p.bold && !p.italic && !p.underline && !p.gold);
  return { rich: plainOnly ? undefined : rich, plain };
}

/** One printed line: abilities are separated by a double space in the API text. */
export type EffectLine = EffectPart[];

/** `alteredicons` code points and optical sizes matching official Altered cards. */
export const ICONS: Record<string, { glyph: string; scale: number; title: string }> = {
  R: { glyph: '\ue024', scale: 1, title: $localize`:@@rules.icon.playedFromReserve:Joué depuis la Réserve` },
  J: { glyph: '\ue026', scale: 0.88, title: $localize`:@@rules.icon.playedFromAnywhere:Quand j’entre en jeu` },
  H: { glyph: '\ue023', scale: 0.96, title: $localize`:@@rules.icon.playedFromHand:Joué depuis la Main` },
  T: { glyph: '\ue027', scale: 0.98, title: $localize`:@@rules.icon.exhaustMe:Épuisez-moi` },
  D: { glyph: '\ue029', scale: 1.12, title: $localize`:@@rules.icon.discardMeFromReserve:Défaussez-moi de la Réserve` },
  O: { glyph: '\ue02d', scale: 0.96, title: $localize`:@@rules.icon.ocean:Océan` },
  M: { glyph: '\ue025', scale: 0.96, title: $localize`:@@rules.icon.mountain:Montagne` },
  V: { glyph: '\ue037', scale: 0.96, title: $localize`:@@rules.icon.forest:Forêt` },
  I: { glyph: '\ue02f', scale: 0.96, title: $localize`:@@rules.icon.support:Capacité de soutien` },
};
/** Pen glyph before the artist name in the card footer. */
export const PEN_GLYPH = '\ue02e';

const CIRCLED_DIGITS: Record<string, string> = {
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
const TOKEN = /\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g;

/**
 * Card text markup (cards API), read like the Altered site renderer: `{J}` icons, `{2}` circled
 * digits, `{X}` bold, `[keyword]` bold, `[[link]]` bold underlined, `#text#` gold, `(reminder)`
 * italic, `[]` a space, `—` a hyphen, and a double space between two abilities. Spaces are kept
 * as printed.
 */
export function effectLines(text: string | null | undefined): EffectLine[] {
  if (!text?.trim()) return [];
  const normalized = text.replace(/—/g, '-');
  const totalHashes = (normalized.match(/#/g) ?? []).length;
  const allowCrossLineGold = totalHashes >= 2 && totalHashes % 2 === 0;
  let gold = false;
  return normalized
    .split(/\r?\n| {2}/)
    .map((raw) => {
      const parsed = parseLine(raw, gold, allowCrossLineGold);
      gold = parsed.gold;
      return parsed.parts;
    })
    .filter((line) => line.some((p) => p.kind !== 'text' || p.text.trim()));
}

function findReminderRanges(line: string): Map<number, number> {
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
): { parts: EffectLine; gold: boolean } {
  const parts: EffectLine = [];
  const reminderRanges = findReminderRanges(line);
  let italicDepth = 0;
  let reminderEnd = -1;
  let gold = allowCrossLineGold ? initialGold : false;
  const push = (text: string, style: TextStyle = {}) => {
    if (!text) return;
    const isReminder = reminderEnd !== -1;
    const s: TextStyle = {
      ...style,
      ...(italicDepth > 0 || isReminder ? { italic: true } : {}),
      ...(isReminder ? { reminder: true } : {}),
      ...(gold ? { gold: true } : {}),
    };
    const last = parts[parts.length - 1];
    if (last?.kind === 'text' && sameStyle(last, s)) last.text += text;
    else parts.push({ kind: 'text', text, ...s });
  };
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    const idx = m.index ?? 0;
    push(line.slice(at, idx));
    at = idx + m[0].length;
    const [all, link, keyword, code] = m;
    const isReminder = reminderEnd !== -1;
    if (link !== undefined) push(link, { bold: true, underline: true });
    else if (all === '[]') push(' ');
    else if (keyword !== undefined) push(keyword, isUnderlinedKeyword(keyword) ? { bold: true, underline: true } : { bold: true });
    else if (all === '#') {
      if (gold) {
        gold = false;
      } else if (allowCrossLineGold || line.indexOf('#', at) !== -1) {
        gold = true;
      } else {
        push('#');
      }
    } else if (code !== undefined) {
      const upper = code.toUpperCase();
      const icon = ICONS[upper];
      if (icon) parts.push({ kind: 'icon', ...icon, ...(gold ? { gold: true } : {}), ...(isReminder ? { reminder: true } : {}) });
      else if (CIRCLED_DIGITS[upper]) {
        parts.push({
          kind: 'number',
          glyph: CIRCLED_DIGITS[upper],
          text: upper,
          ...(gold ? { gold: true } : {}),
          ...(isReminder ? { reminder: true } : {}),
        });
      } else push(code, { bold: true });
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

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESC[ch]);
}

/** Renders effect lines as escaped HTML paragraphs without adding spaces between parts. */
export function linesHtml(lines: EffectLine[]): string {
  return lines.map((line) => `<p>${line.map(partHtml).join('')}</p>`).join('');
}

function partHtml(part: EffectPart): string {
  if (part.kind === 'icon') {
    const label = esc(part.title);
    const baseScale = Number(part.scale);
    const scale = Number.isFinite(baseScale) ? (part.reminder ? +(baseScale * REMINDER_SCALE).toFixed(3) : baseScale) : 1;
    const cls = ['glyph', part.reminder && 'rem', part.gold && 'gold'].filter(Boolean).join(' ');
    return `<span class="${cls}" role="img" style="font-size: ${scale}em" aria-label="${label}" title="${label}">${esc(part.glyph)}</span>`;
  }
  if (part.kind === 'number') {
    const cls = ['num', part.reminder && 'rem', part.gold && 'gold'].filter(Boolean).join(' ');
    return `<span class="${cls}" role="img" aria-label="${esc(part.text)}">${esc(part.glyph)}</span>`;
  }
  const cls = [part.bold && 'b', part.italic && 'i', part.reminder && 'rem', part.underline && 'u', part.gold && 'gold']
    .filter(Boolean)
    .join(' ');
  return `<span${cls ? ` class="${cls}"` : ''}>${esc(part.text)}</span>`;
}

/** Printed length, the measure the renderer uses to pick the frame and the text size. */
export function printedLength(lines: EffectLine[]): number {
  const chars = lines.reduce((n, line) => n + line.reduce((m, p) => m + (p.kind === 'text' ? p.text.length : 1), 0), 0);
  return chars + Math.max(0, lines.length - 1);
}

/** `echoEffect` is a string, a locale map, or a list of either depending on the endpoint. */
export function echoText(value: Card['echoEffect'], locale: 'fr' | 'en' = cardLocale()): string {
  if (!value) return '';
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => localizedText(v, locale)).filter(Boolean).join('  ');
}

export function cardEffects(card: Card): { main: EffectLine[]; echo: EffectLine[] } {
  return {
    main: effectLines(localizedText(card.mainEffect, cardLocale())),
    echo: effectLines(echoText(card.echoEffect)),
  };
}
