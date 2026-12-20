import {
  effectLines as rendererEffectLines,
  echoText as rendererEchoText,
  type EffectLine,
  type EffectPart,
  type TextStyle,
} from '@ac/card-renderer/text';
import { cardLocale } from '../../core/i18n/locale.service';
import type { RichPart } from '../fields/types';
import type { Card } from './card-models';

export type { EffectLine, EffectPart, RichPart, TextStyle };

/** `alteredicons` code points and optical sizes matching official Altered cards, with localized titles. */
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

/**
 * Card text markup (cards API), delegating to `@ac/card-renderer/text` with localized icon titles
 * and em-dash normalization matching the SPA display rules.
 */
export function effectLines(text: string | null | undefined): EffectLine[] {
  return rendererEffectLines(text, { icons: ICONS, normalizeEmDash: true });
}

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

/** `echoEffect` is a string, a locale map, or a list of either depending on the endpoint. */
export function echoText(value: Card['echoEffect'], locale: string = cardLocale()): string {
  return rendererEchoText(value ?? null, locale);
}
