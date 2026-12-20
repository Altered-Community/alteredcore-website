import { ADOBE_RGB_FILTER_ID, buildFontFaceCss, CARD_RENDERER_STYLES, createAdobeRgbFilterSvg, ensureAdobeRgbFilter, ensureCardFontsLoaded, injectCardRendererStyles } from './styles';
import { type BgTransform, type CardRenderData, type CardRenderOptions } from './types';
export { ADOBE_RGB_FILTER_ID, buildFontFaceCss, CARD_RENDERER_STYLES, createAdobeRgbFilterSvg, ensureAdobeRgbFilter, ensureCardFontsLoaded, injectCardRendererStyles, };
export declare function normalizeBgTransform(input?: Partial<BgTransform> | null): BgTransform;
export declare function buildQrSvg(payload: string, opts?: {
    label?: string;
}): string;
export interface RenderedCardHandle {
    element: HTMLElement;
    cleanup: () => void;
    ready: Promise<void>;
    updateBgTransform: (bg?: Partial<BgTransform> | null) => void;
    relayout: () => void;
}
/**
 * Render an Altered card face into a standalone DOM element (zero Angular dependency).
 * Supports all rarities (`COMMON`, `RARE`, `EXALTED`, `UNIQUE`) and all card types.
 */
export declare function renderCardElement(card: CardRenderData, options?: CardRenderOptions, targetDocument?: Document): RenderedCardHandle;
