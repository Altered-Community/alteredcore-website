import type { CardRenderData } from './types';
export interface TextStyle {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    gold?: boolean;
    reminder?: boolean;
}
export type EffectPart = ({
    kind: 'text';
    text: string;
} & TextStyle) | {
    kind: 'icon';
    glyph: string;
    scale: number;
    title: string;
    gold?: boolean;
    reminder?: boolean;
} | {
    kind: 'number';
    glyph: string;
    text: string;
    gold?: boolean;
    reminder?: boolean;
};
export type EffectLine = EffectPart[];
export declare const ICONS: Record<string, {
    glyph: string;
    scale: number;
    title: string;
}>;
export declare const PEN_GLYPH = "\uE02E";
/** Official geometric circled digits `0`–`9` and `X` inside `alteredicons.woff2`. */
export declare const CIRCLED_DIGITS: Record<string, string>;
/** Returns true for status keywords that official Altered cards always print bold and underlined. */
export declare function isUnderlinedKeyword(keyword: string): boolean;
/** Equivalent character budget added per main ability line beyond 3 when picking the main font size. */
export declare const EXTRA_MAIN_LINE_CHARS = 36;
/** Equivalent character budget added per support/echo ability line beyond 2. */
export declare const EXTRA_SUPPORT_LINE_CHARS = 55;
/** Visible length of main effect as Altered-Card-Renderer measures it for frame selection. */
export declare function rawEffectLength(text: string): number;
/**
 * Splits a Feat (`Prouesse`) card's mainEffect into the main box lines and the `[Completed]` /
 * `[Accomplie]` unlock line(s) that belong in the bottom silver bar of Feat frames.
 */
export declare function splitFeatCompletedEffect(text: string | null | undefined): {
    main: string;
    completed: string;
};
export interface EffectLinesOptions {
    icons?: Record<string, {
        glyph: string;
        scale: number;
        title: string;
    }>;
    normalizeEmDash?: boolean;
}
export interface LinesHtmlOptions {
    lineTag?: 'span' | 'p';
    lineClass?: string;
}
/** Parse Altered card effect markup into styled runs per ability line. */
export declare function effectLines(text: string | null | undefined, opts?: EffectLinesOptions): EffectLine[];
/** Identify top-level parenthesized ranges that carry genuine reminder text (clauses/sentences, not single-token shorthands like `({T})` or `(#gold#)`). */
export declare function findReminderRanges(line: string): Map<number, number>;
export declare function linesHtml(lines: EffectLine[], opts?: LinesHtmlOptions): string;
export declare function printedLength(lines: EffectLine[]): number;
export declare function echoText(value: CardRenderData['echoEffect'], locale?: string): string;
export declare function cardEffects(card: CardRenderData, locale?: string): {
    main: EffectLine[];
    echo: EffectLine[];
};
export declare function effectFontPx(length: number, lineCount?: number, maxBasePx?: number, compactNarrow?: boolean): number;
export declare function supportFontPx(length: number, lineCount?: number): number;
