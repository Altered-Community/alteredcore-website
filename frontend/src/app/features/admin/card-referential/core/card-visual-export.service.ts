import { Service, inject } from '@angular/core';
import { goldTextOf, type CardRenderData } from '@ac/card-renderer';
import { ApiError, CardApiService, type SourceArtResponse } from './card-api.service';
import { CardRendererService, DEFAULT_ART_CONFIG, pickCanonicalCommon } from './card-renderer.service';
import { composeEffectTexts } from './effect-text';
import {
  isFanReference,
  type ArtConfig,
  type CardDetailResponse,
  type CardPrint,
  type CardSet,
  type FamilyDetailResponse,
  type ReminderMode,
} from './models';
import { ReferentialStore } from './referential.store';

export interface RenderAndUploadOptions {
  /** Override source artwork file (e.g. newly uploaded image). */
  sourceFile?: File | null;
  /** Reprint reference to pull source artwork from when no sourceFile is supplied. */
  reprintOf?: string | null;
  /** Reason string persisted with upload-images. */
  reason?: string | null;
  /** Art crop/flip config snapshot; when provided with persistArtConfig=true, persisted on print. */
  artConfigSnapshot?: ArtConfig;
  persistArtConfig?: boolean;
  /** When true, throws on missing renderer/sourceArt instead of returning 'skipped'/'source_error'. */
  requireSourceArt?: boolean;
  /** Optional known CardPrint metadata for FAN_ missing-art check. */
  printHint?: Partial<Pick<CardPrint, 'reference' | 'hasCommunityImages' | 'reprintOf'>>;
  /** Optional fallback CardSet metadata if not yet in store.referentials(). */
  setMetaHint?: CardSet | null;
  /** Optional pre-fetched Common sibling detail for Rare gold-diff highlighting. */
  commonDetail?: CardDetailResponse | null;
  /** Optional caches for batch regeneration (releases-section). */
  familyCache?: Map<number, FamilyDetailResponse | null>;
  commonCache?: Map<string, CardDetailResponse | null>;
  /** Optional family prints array to avoid an extra getFamily call when already loaded. */
  familyPrints?: readonly CardPrint[] | null;
  /** Force refreshing the Common baseline even if commonDetail matches reference. */
  refreshCommonBaseline?: boolean;
  /** Optional callback to surface non-fatal errors when refreshing the Common sibling baseline. */
  onCommonRefreshError?: (commonRef: string, err: unknown) => void;
  /** Optional AbortSignal forwarded to source-art fetch. */
  signal?: AbortSignal;
}

export type RenderAndUploadResult = 'uploaded' | 'skipped' | 'source_error';

@Service()
export class CardVisualExportService {
  private readonly api = inject(CardApiService);
  private readonly renderer = inject(CardRendererService);
  private readonly store = inject(ReferentialStore);

  /** Canonical Common (`C`) sibling rendered baseline used to highlight Rare (`R`) divergences in gold. */
  buildCommonBaseline(common: CardDetailResponse | null, mode: ReminderMode = 'printed'): CardRenderData | null {
    if (!common || common.print.rarityReference !== 'C') return null;
    const refs = this.store.referentials();
    const hasStructuredLines = (common.effects?.length ?? 0) > 0;
    const composed = hasStructuredLines
      ? composeEffectTexts(common.effects, refs?.keywords, refs?.reminders, mode, refs?.fragmentReminders)
      : null;
    return this.renderer.toCardRenderData(
      CardRendererService.toRenderInput(common.family, common.print, {
        artistName: common.artist?.nickName ?? this.store.artistName(common.print.artistId),
        mainEffect: composed ? composed.mainEffect : mode === 'printed' ? (common.mainEffect ?? {}) : {},
        echoEffect: composed ? composed.echoEffect : mode === 'printed' ? (common.echoEffect ?? {}) : {},
        setLogoUrl: null,
      }),
    );
  }

  /**
   * Shared render+upload pipeline for CardForge and ReleasesSection.
   * Uses `CardApiService.fetchSourceArt()` for source art, always reloads authoritative card state from CardApi,
   * composes effects with `composeEffectTexts()`, and surfaces Common-baseline refresh failures.
   */
  async renderAndUploadPrint(
    reference: string,
    opts: RenderAndUploadOptions = {},
  ): Promise<RenderAndUploadResult> {
    if (!this.renderer.hasUniversalRenderer()) {
      if (opts.requireSourceArt) {
        throw new Error(
          $localize`:@@cardref.forge.rendererUnavailable:Le moteur de rendu est indisponible : les visuels n’ont pas pu être générés.`,
        );
      }
      return 'skipped';
    }

    const hintRef = opts.printHint?.reference ?? reference;
    const effectiveReprint = opts.reprintOf ?? opts.printHint?.reprintOf ?? '';
    let adobeRgbOpt: { adobeRgbSource?: boolean } | undefined;
    let artSource: Blob | null = opts.sourceFile ?? null;

    if (!artSource) {
      if (
        opts.printHint &&
        !effectiveReprint &&
        !opts.printHint.hasCommunityImages &&
        isFanReference(hintRef)
      ) {
        if (opts.requireSourceArt) {
          throw new Error(
            $localize`:@@cardref.forge.sourceArtMissing:Aucune illustration source disponible : importez une image ou choisissez une réédition.`,
          );
        }
        return 'skipped';
      }
      const artRef = effectiveReprint || reference;
      let artRes: SourceArtResponse;
      try {
        artRes = await this.api.fetchSourceArt(artRef, opts.signal);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status > 0) {
          if (opts.requireSourceArt) {
            throw new Error(
              $localize`:@@cardref.forge.sourceArtFetchFailed:Impossible de récupérer l’illustration source (HTTP ${err.status}:status:) : les visuels n’ont pas été mis à jour.`,
              { cause: err },
            );
          }
          return 'source_error';
        }
        throw err;
      }
      if (artRes.colorSpace !== null) {
        adobeRgbOpt = { adobeRgbSource: artRes.colorSpace === 'adobe-rgb' };
      }
      artSource = artRes.blob;
    }

    // Reload authoritative saved card state from CardApi so unsaved edits never bleed onto CDN images.
    const freshCard = await this.api.getCard(reference);
    const refs = this.store.referentials();
    const hasStructuredLines = (freshCard.effects?.length ?? 0) > 0;
    const composed = hasStructuredLines
      ? composeEffectTexts(freshCard.effects, refs?.keywords, refs?.reminders, 'printed', refs?.fragmentReminders)
      : null;

    let commonDetail = opts.commonDetail ?? null;
    if (freshCard.print.rarityReference === 'R' && freshCard.print.cardFamilyId) {
      let prints = opts.familyPrints ?? null;
      if (!prints) {
        let fam = opts.familyCache?.get(freshCard.print.cardFamilyId);
        if (fam === undefined) {
          try {
            fam = await this.api.getFamily(freshCard.print.cardFamilyId);
          } catch (err) {
            console.warn(`CardVisualExportService: failed to load family #${freshCard.print.cardFamilyId} for Common baseline`, err);
            opts.onCommonRefreshError?.(`family#${freshCard.print.cardFamilyId}`, err);
            fam = null;
          }
          opts.familyCache?.set(freshCard.print.cardFamilyId, fam);
        }
        prints = fam?.prints ?? null;
      }

      const canonicalCommon = prints ? pickCanonicalCommon(prints, freshCard.print) : null;
      if (
        canonicalCommon &&
        (opts.refreshCommonBaseline || commonDetail?.print.reference !== canonicalCommon.reference)
      ) {
        const cached = opts.commonCache?.get(canonicalCommon.reference);
        if (cached !== undefined) {
          commonDetail = cached;
        } else {
          try {
            const loaded = await this.api.getCard(canonicalCommon.reference);
            commonDetail = loaded;
            opts.commonCache?.set(canonicalCommon.reference, loaded);
          } catch (err) {
            console.warn(`CardVisualExportService: failed to refresh Common baseline ${canonicalCommon.reference}`, err);
            opts.onCommonRefreshError?.(canonicalCommon.reference, err);
            opts.commonCache?.set(canonicalCommon.reference, null);
          }
        }
      }
    }

    const setRef = freshCard.print.setReference;
    const setMeta = this.store.setByRef(setRef) ?? opts.setMetaHint ?? null;
    const exportArtConfig = opts.artConfigSnapshot
      ? { ...opts.artConfigSnapshot }
      : freshCard.print.artConfig
        ? { ...DEFAULT_ART_CONFIG, ...freshCard.print.artConfig }
        : { ...DEFAULT_ART_CONFIG };

    const renderInput = CardRendererService.toRenderInput(freshCard.family, freshCard.print, {
      artistName: freshCard.artist?.nickName ?? this.store.artistName(freshCard.print.artistId),
      mainEffect: composed ? composed.mainEffect : (freshCard.mainEffect ?? {}),
      echoEffect: composed ? composed.echoEffect : (freshCard.echoEffect ?? {}),
      goldText: goldTextOf(freshCard.effects),
      setLogoUrl: this.store.setLogoUrl(setMeta),
      setMeta,
    });
    renderInput.artConfig = exportArtConfig;
    renderInput.commonCard =
      freshCard.print.rarityReference === 'R' ? this.buildCommonBaseline(commonDetail, 'printed') : null;

    const bundle = await this.renderer.exportAllLocales(renderInput, artSource, adobeRgbOpt);
    const fd = this.renderer.buildUploadFormData(bundle, {
      ...(opts.persistArtConfig ? { artConfig: exportArtConfig } : {}),
      sourceFile: opts.sourceFile ?? null,
      reason: opts.reason ?? null,
    });
    await this.api.uploadPrintImages(reference, fd);
    return 'uploaded';
  }
}
