import type { effectLines } from './text';
export declare const QR_CLEAR_TOP_PCT = 78.2;
export declare function cardCqw(px: number): string;
export declare function titleFontPx(text: string, isHero?: boolean): number;
export declare function typeFontPx(text: string, isHero?: boolean): number;
export declare function permanentReminderFontPx(text: string): number;
export declare function footerFontPx(text: string): number;
export declare function estimateLinesHeightPct(lines: ReturnType<typeof effectLines>, px: number, startPct: number, wideWidthPct: number, flavorStr?: string): number;
export declare function estimateFloatVpadCqw(lines: ReturnType<typeof effectLines>, px: number, boxTop: number, boxBottom: number, wideWidthPct: number, flavorStr?: string): number;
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
export declare function relayoutCardFace(params: RelayoutCardFaceParams): void;
