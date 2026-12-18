import { type BgTransform, type CardRenderData } from './types';
export declare const DEFAULT_ART_CONFIG: BgTransform;
export interface ApiRefEntry {
    reference: string;
    name?: Record<string, string>;
}
export interface ApiSetEntry {
    reference: string;
    name?: Record<string, string>;
    hasLogo?: boolean;
    logoVersion?: number;
    logoExtension?: string | null;
}
export interface ApiPrintSummary {
    reference: string;
    cardFamilyId?: number;
    setReference: string;
    factionReference: string;
    rarityReference: string;
    productReference?: string;
    reprintOf?: string | null;
    collectorNumberFormatted?: string | null;
    mainCost?: number | null;
    recallCost?: number | null;
    forestPower?: number | null;
    mountainPower?: number | null;
    oceanPower?: number | null;
    reserve?: number | null;
    permanent?: number | null;
    hasCommunityImages?: boolean;
    imageVersion?: number;
    artConfig?: Partial<BgTransform> | null;
}
export interface ApiCardDetail {
    family?: {
        id?: number;
        cardTypeReference?: string;
        name?: Record<string, string>;
        flavorText?: Record<string, string>;
        subTypes?: string[];
    };
    print?: ApiPrintSummary;
    artist?: {
        nickName?: string | null;
    } | null;
    mainEffect?: Record<string, string>;
    echoEffect?: Record<string, string>;
}
export interface ApiReferentials {
    cardTypes?: ApiRefEntry[];
    cardSubTypes?: ApiRefEntry[];
}
/**
 * Selects the canonical common print baseline for rare-card stat/effect divergence highlighting.
 * Prefers the same-set booster non-reprint common, then any same-set common, then any booster common.
 */
export declare function pickCanonicalCommon<T extends ApiPrintSummary>(prints: readonly T[] | undefined | null, targetPrint: Pick<ApiPrintSummary, 'setReference'> | undefined | null): T | null;
/**
 * Converts a CardApi `/api/cards/{ref}` detail response into `CardRenderData` for the shared renderer.
 * Single shared implementation replacing duplicated Vanilla JS conversion in `releases-publish.js`.
 */
export declare function toCardRenderDataFromApi(card: ApiCardDetail | undefined | null, refs: ApiReferentials | undefined | null, setObj: ApiSetEntry | undefined | null, artConfig?: Partial<BgTransform> | null): CardRenderData;
