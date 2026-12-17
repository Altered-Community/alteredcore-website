import type { CardRenderData } from './types';
import { resolveLocalizedText } from './cdn';

export interface TextStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  gold?: boolean;
}

export type EffectPart =
  | ({ kind: 'text'; text: string } & TextStyle)
  | { kind: 'icon'; glyph: string; scale: number; title: string }
  | { kind: 'number'; glyph: string; text: string };

export type EffectLine = EffectPart[];

export const ICONS: Record<string, { glyph: string; scale: number; title: string }> = {
  R: { glyph: '\ue024', scale: 1, title: 'Reserve' },
  J: { glyph: '\ue026', scale: 0.8, title: 'Play' },
  H: { glyph: '\ue023', scale: 1, title: 'Hand' },
  T: { glyph: '\ue027', scale: 1, title: 'Exhaust' },
  D: { glyph: '\ue029', scale: 1.2, title: 'Discard from Reserve' },
  O: { glyph: '\ue02d', scale: 1, title: 'Ocean' },
  M: { glyph: '\ue025', scale: 1, title: 'Mountain' },
  V: { glyph: '\ue037', scale: 1, title: 'Forest' },
  I: { glyph: '\ue02f', scale: 0.8, title: 'Initiative' },
};

export const PEN_GLYPH = '\ue02e';

const CIRCLED = ['\u24ea', '\u2776', '\u2777', '\u2778', '\u2779', '\u277a', '\u277b', '\u277c', '\u277d', '\u277e'];

const TOKEN_RE = /\[\[(.*?)\]\]|\[\]|\[(.*?)\]|#(.*?)#|\{([A-Za-z0-9])\}|[()]/g;

/** Visible length of main effect as Altered-Card-Renderer measures it for frame selection. */
export function rawEffectLength(text: string): number {
  return text
    .replace(/\{[A-Za-z0-9]\}/g, 'X')
    .replace(/\[\]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim().length;
}

/** Parse Altered card effect markup into styled runs per ability line. */
export function effectLines(text: string | null | undefined): EffectLine[] {
  if (!text?.trim()) return [];
  return text
    .replace(/—/g, '-')
    .split(/  |\r?\n/)
    .map(parseLine)
    .filter((line) => line.some((p) => p.kind !== 'text' || p.text.trim().length > 0));
}

function parseLine(line: string): EffectLine {
  const parts: EffectLine = [];
  let italic = false;

  const push = (text: string, style: TextStyle = {}): void => {
    if (!text) return;
    const s: TextStyle = { ...style, ...(italic ? { italic: true } : {}) };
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
    const [all, link, keyword, gold, code] = m;
    if (link !== undefined) {
      push(link, { bold: true, underline: true });
    } else if (all === '[]') {
      push(' ');
    } else if (keyword !== undefined) {
      push(keyword, { bold: true });
    } else if (gold !== undefined) {
      push(gold, { gold: true });
    } else if (code !== undefined) {
      const icon = ICONS[code.toUpperCase()];
      if (icon) {
        parts.push({ kind: 'icon', ...icon });
      } else if (/\d/.test(code)) {
        parts.push({ kind: 'number', glyph: CIRCLED[Number(code)], text: code });
      } else {
        push(code, { bold: true });
      }
    } else if (all === '(') {
      push('(');
      italic = true;
    } else {
      italic = false;
      push(')');
    }
  }
  push(line.slice(at));
  return parts;
}

function sameStyle(a: TextStyle, b: TextStyle): boolean {
  return !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline && !!a.gold === !!b.gold;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESC[ch]);
}

export function linesHtml(lines: EffectLine[]): string {
  return lines.map((line) => `<p>${line.map(partHtml).join('')}</p>`).join('');
}

function partHtml(part: EffectPart): string {
  if (part.kind === 'icon') {
    const label = esc(part.title);
    return `<span class="glyph" role="img" style="font-size:${part.scale}em" aria-label="${label}" title="${label}">${esc(part.glyph)}</span>`;
  }
  if (part.kind === 'number') {
    return `<span class="num" role="img" aria-label="${esc(part.text)}">${esc(part.glyph)}</span>`;
  }
  const cls = [part.bold && 'b', part.italic && 'i', part.underline && 'u', part.gold && 'gold'].filter(Boolean).join(' ');
  return `<span${cls ? ` class="${cls}"` : ''}>${esc(part.text)}</span>`;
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

export function effectFontPx(length: number): number {
  return stepSize(length, 31, [[180, 28], [250, 25], [330, 22], [420, 19]]);
}

export function supportFontPx(length: number): number {
  return stepSize(length, 25, [[120, 22], [180, 19], [250, 16]]);
}
