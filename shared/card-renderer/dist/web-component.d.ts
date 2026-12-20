import { pickCanonicalCommon, toCardRenderDataFromApi } from './api-adapter';
import { communitySetLogoUrl, isAdobeRgbCdnSet } from './cdn';
import { type RenderedCardHandle } from './dom';
import type { CardLocale, CardRenderData, CardRenderOptions, ExportCardBlobs, ExportCardLocalesBlobs, ExportCardLocalesOptions, ExportCardOptions } from './types';
export interface AlteredRendererGlobalConfig {
    cardsApiUrl?: string;
    cdnUrl?: string;
    communityCdnUrl?: string;
    assetsBaseUrl?: string;
    fetchMode?: 'batch' | 'single';
    locale?: CardLocale | string;
}
declare global {
    interface Window {
        ALTERED_RENDER_CONFIG?: AlteredRendererGlobalConfig;
        AC_CDN_CONFIG?: {
            cdnUrl?: string;
            communityCdnUrl?: string;
            cardsApiUrl?: string;
        };
        AlteredRender?: typeof AlteredRenderApi;
    }
}
export declare function fetchCardBatched(ref: string, options?: {
    apiUrl?: string;
    locale?: CardLocale | string;
    fetchMode?: 'batch' | 'single';
}): Promise<CardRenderData | null>;
export declare function clearCardFetchCache(): void;
declare const BaseElement: typeof HTMLElement;
export declare class AlteredCardElement extends BaseElement {
    static get observedAttributes(): string[];
    private _card;
    private _handle;
    private _qrCleanup;
    private _shadowBase;
    private _renderSeq;
    private _shadow;
    constructor();
    get ref(): string;
    set ref(value: string);
    get locale(): CardLocale;
    set locale(value: string);
    get mode(): string;
    set mode(value: string);
    get card(): CardRenderData | null;
    set card(value: CardRenderData | null);
    connectedCallback(): void;
    disconnectedCallback(): void;
    attributeChangedCallback(_name: string, oldValue: string | null, newValue: string | null): void;
    private disposeHandle;
    private ensureShadowStyles;
    private clearShadowContent;
    private markReady;
    private renderQrCodeOnly;
    render(): Promise<void>;
}
export declare function registerAlteredCardElement(tagName?: string): void;
export declare const AlteredRenderApi: {
    version: string;
    init(config?: AlteredRendererGlobalConfig): void;
    render(card: CardRenderData, options?: CardRenderOptions): RenderedCardHandle;
    mount(target: Element, card: CardRenderData, options?: CardRenderOptions): RenderedCardHandle;
    mountFromApi(target: Element, ref: string, options?: CardRenderOptions & {
        apiUrl?: string;
    }): Promise<RenderedCardHandle | null>;
    exportImages(card: CardRenderData, options?: ExportCardOptions): Promise<ExportCardBlobs>;
    exportLocales(card: CardRenderData, options?: ExportCardLocalesOptions): Promise<ExportCardLocalesBlobs>;
    DEFAULT_ART_CONFIG: Readonly<import("./types").BgTransform>;
    communitySetLogoUrl: typeof communitySetLogoUrl;
    isAdobeRgbCdnSet: typeof isAdobeRgbCdnSet;
    pickCanonicalCommon: typeof pickCanonicalCommon;
    toCardRenderDataFromApi: typeof toCardRenderDataFromApi;
};
export {};
