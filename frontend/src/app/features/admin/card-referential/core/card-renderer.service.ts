import { Service, inject } from '@angular/core';
import {
  DEFAULT_BG_TRANSFORM,
  exportCardLocales,
  isAdobeRgbCdnSet,
  pickCanonicalCommon,
  type BgTransform,
  type CardRenderData,
} from '@ac/card-renderer';
import { ALTERED_CORE } from './cardref-host.token';
import {
  PREVIEW_LANGS,
  type ArtConfig,
  type CardFamily,
  type CardPrint,
  type CardSet,
  type PreviewLang,
} from './models';
import { ReferentialStore } from './referential.store';

export { isAdobeRgbCdnSet, pickCanonicalCommon };

export interface CardRenderInput {
  reference: string;
  cardTypeReference: string;
  factionReference: string;
  rarityReference: string;
  setReference: string;
  setMeta?: CardSet | null;
  collectorNumberFormatted: string | null;
  artistName: string;
  name: Record<string, string>;
  mainEffect: Record<string, string>;
  echoEffect: Record<string, string>;
  /** Gold zones set by hand on a Rare (`goldTextOf`). */
  goldText?: Record<string, string> | null;
  flavorText?: Record<string, string>;
  subTypes: string[];
  mainCost: number | null;
  recallCost: number | null;
  forestPower: number | null;
  mountainPower: number | null;
  oceanPower: number | null;
  reserve: number | null;
  permanent: number | null;
  artConfig: ArtConfig;
  setLogoUrl: string | null;
  hasCommunityImages?: boolean;
  imageVersion?: number;
  /** Optional Common (`C`) sibling card used to highlight Rare (`R`) stat and effect divergences in gold. */
  commonCard?: CardRenderData | null;
}

export interface ExportedCardBundle {
  sd: Record<PreviewLang, Blob>;
  hd: Record<PreviewLang, Blob>;
  asset: Blob;
  hero?: Blob;
}

export const DEFAULT_ART_CONFIG: ArtConfig = { ...DEFAULT_BG_TRANSFORM };

@Service()
export class CardRendererService {
  private readonly host = inject(ALTERED_CORE);
  private readonly store = inject(ReferentialStore);

  assetsBaseUrl(): string {
    return `${this.host.baseUrl}/assets/card-renderer`;
  }

  hasUniversalRenderer(): boolean {
    return typeof exportCardLocales === 'function';
  }

  toCardRenderData(input: CardRenderInput): CardRenderData {
    const refs = this.store.referentials();
    const cardTypeEntry = refs?.cardTypes.find((t) => t.reference === input.cardTypeReference);
    const subTypeMap = new Map((refs?.cardSubTypes ?? []).map((s) => [s.reference, s]));
    return {
      reference: input.reference,
      name: input.name,
      faction: { code: input.factionReference },
      cardType: {
        reference: input.cardTypeReference,
        ...(cardTypeEntry?.name ? { name: cardTypeEntry.name } : {}),
      },
      cardSubTypes: input.subTypes.map((s) => {
        const sub = subTypeMap.get(s);
        return sub?.name ? { reference: s, name: sub.name } : { reference: s };
      }),
      cardRarity: { reference: input.rarityReference },
      mainCost: input.mainCost,
      recallCost: input.recallCost,
      forestPower: input.forestPower,
      mountainPower: input.mountainPower,
      oceanPower: input.oceanPower,
      reserve: input.reserve,
      permanent: input.permanent,
      mainEffect: input.mainEffect,
      echoEffect: input.echoEffect,
      ...(input.goldText ? { goldText: input.goldText } : {}),
      flavorText: input.flavorText ?? null,
      collectorNumberFormatted: input.collectorNumberFormatted,
      artists: input.artistName ? [{ name: input.artistName }] : [],
      set: input.setMeta
        ? {
            reference: input.setMeta.reference,
            name: input.setMeta.name,
            hasLogo: input.setMeta.hasLogo,
            logoVersion: input.setMeta.logoVersion,
            logoExtension: input.setMeta.logoExtension,
          }
        : { reference: input.setReference },
      artConfig: input.artConfig,
      ...(input.hasCommunityImages !== undefined ? { hasCommunityImages: input.hasCommunityImages } : {}),
      ...(input.imageVersion !== undefined ? { imageVersion: input.imageVersion } : {}),
    };
  }

  async exportAllLocales(
    input: CardRenderInput,
    sourceArt: Blob | string,
    opts?: { adobeRgbSource?: boolean },
  ): Promise<ExportedCardBundle> {
    const data = this.toCardRenderData(input);
    const ctx = this.store.context();
    const cdnUrl = ctx?.cdnUrl || this.host.services.cdn || undefined;
    const communityCdnUrl = ctx?.communityCdnUrl || cdnUrl;
    const assetsBaseUrl = this.assetsBaseUrl();

    const exported = await exportCardLocales(data, {
      locales: PREVIEW_LANGS,
      assetsBaseUrl,
      cdnUrl,
      communityCdnUrl,
      illustrationSource: sourceArt,
      bgTransform: input.artConfig as Partial<BgTransform>,
      setLogoSource: input.setLogoUrl,
      commonCard: input.commonCard ?? undefined,
      qrNonce: false,
      ...(opts?.adobeRgbSource !== undefined ? { adobeRgbSource: opts.adobeRgbSource } : {}),
    });

    if (!exported.assetWebp) {
      throw new Error('Asset WebP generation returned empty result.');
    }

    return {
      sd: exported.sd,
      hd: exported.hd,
      asset: exported.assetWebp,
      ...(exported.heroWebp ? { hero: exported.heroWebp } : {}),
    };
  }

  buildUploadFormData(
    bundle: ExportedCardBundle,
    opts: {
      artConfig?: ArtConfig | null;
      sourceFile?: File | null;
      reason?: string | null;
    } = {},
  ): FormData {
    const fd = new FormData();
    for (const lang of PREVIEW_LANGS) {
      fd.append(`sd_${lang}`, bundle.sd[lang], `${lang}.webp`);
      fd.append(`hd_${lang}`, bundle.hd[lang], `${lang}.jpg`);
    }
    fd.append('asset', bundle.asset, 'asset.webp');
    if (bundle.hero) {
      fd.append('hero', bundle.hero, 'hero.webp');
    }
    if (opts.sourceFile) {
      fd.append('source', opts.sourceFile, opts.sourceFile.name);
    }
    if (opts.artConfig != null) {
      fd.append('artConfig', JSON.stringify(opts.artConfig));
    }
    if (opts.reason) {
      fd.append('reason', opts.reason);
    }
    return fd;
  }

  static toRenderInput(
    family: CardFamily,
    print: CardPrint,
    extras: {
      artistName: string;
      mainEffect: Record<string, string>;
      echoEffect: Record<string, string>;
      goldText?: Record<string, string> | null;
      setLogoUrl: string | null;
      setMeta?: CardSet | null;
    },
  ): CardRenderInput {
    return {
      reference: print.reference,
      cardTypeReference: family.cardTypeReference,
      factionReference: print.factionReference,
      rarityReference: print.rarityReference,
      setReference: print.setReference,
      setMeta: extras.setMeta ?? null,
      collectorNumberFormatted: print.collectorNumberFormatted,
      artistName: extras.artistName,
      name: family.name ?? {},
      mainEffect: extras.mainEffect,
      echoEffect: extras.echoEffect,
      ...(extras.goldText ? { goldText: extras.goldText } : {}),
      flavorText: family.flavorText ?? {},
      subTypes: family.subTypes ?? [],
      mainCost: print.mainCost,
      recallCost: print.recallCost,
      forestPower: print.forestPower,
      mountainPower: print.mountainPower,
      oceanPower: print.oceanPower,
      reserve: print.reserve,
      permanent: print.permanent,
      artConfig: print.artConfig ? { ...DEFAULT_ART_CONFIG, ...print.artConfig } : { ...DEFAULT_ART_CONFIG },
      setLogoUrl: extras.setLogoUrl,
      hasCommunityImages: print.hasCommunityImages,
      imageVersion: print.imageVersion,
    };
  }
}
