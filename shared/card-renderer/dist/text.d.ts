import type { CardRenderData } from './types';
export interface TextStyle {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    gold?: boolean;
}
export type EffectPart = ({
    kind: 'text';
    text: string;
} & TextStyle) | {
    kind: 'icon';
    glyph: string;
    scale: number;
    title: string;
} | {
    kind: 'number';
    glyph: string;
    text: string;
};
export type EffectLine = EffectPart[];
export declare const ICONS: Record<string, {
    glyph: string;
    scale: number;
    title: string;
}>;
export declare const PEN_GLYPH = "\uE02E";
/** Visible length of main effect as Altered-Card-Renderer measures it for frame selection. */
export declare function rawEffectLength(text: string): number;
/** Parse Altered card effect markup into styled runs per ability line. */
export declare function effectLines(text: string | null | undefined): EffectLine[];
export declare function linesHtml(lines: EffectLine[]): string;
export declare function printedLength(lines: EffectLine[]): number;
export declare function echoText(value: CardRenderData['echoEffect'], locale?: string): string;
export declare function cardEffects(card: CardRenderData, locale?: string): {
    main: EffectLine[];
    echo: EffectLine[];
};
export declare function effectFontPx(length: number): number;
export declare function supportFontPx(length: number): number;
