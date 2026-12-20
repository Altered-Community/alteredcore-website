import type { CardRenderData, CardRenderOptions } from './types';
export declare function resolveBlobOrUrl(source: File | Blob | string | null | undefined): {
    url: string;
    revoke: boolean;
} | null;
export declare function attachImgFallback(img: HTMLImageElement, sources: string[], onDone?: (loadedSrc: string | null) => void): () => void;
export declare function resolveSetLogoChain(card: CardRenderData, options: CardRenderOptions, baseAssets: string): {
    sources: string[];
    customUrl: string | null;
    revokeUrl?: string;
};
