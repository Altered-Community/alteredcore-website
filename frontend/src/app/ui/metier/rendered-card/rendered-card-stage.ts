import { untracked } from '@angular/core';
import type { CardRenderData, CardRenderOptions } from '@ac/card-renderer';
import {
  ensureCardFontsLoaded,
  renderCardElement,
  type RenderedCardHandle,
} from '@ac/card-renderer/dom';
import type { HostService } from '../../../core/host/host.service';

export interface MountCardStageOptions {
  locale: string;
  eager: boolean;
  footerCredit?: string;
  commonCard?: CardRenderData | null;
  onArtStatus?: (status: 'loaded' | 'fallback') => void;
}

/**
 * Mounts a live `@ac/card-renderer` face into an Angular host stage container using
 * the page's CDN and asset origins (read untracked so a change of them never remounts cards).
 */
export function mountRenderedCardStage(
  container: HTMLElement,
  doc: Document,
  host: HostService,
  cardData: CardRenderData,
  options: MountCardStageOptions,
): RenderedCardHandle {
  const { assetsBaseUrl, cdnUrl, communityCdnUrl } = untracked(() => ({
    assetsBaseUrl: host.siteUrl('/assets/card-renderer'),
    cdnUrl: host.cdnUrl() || undefined,
    communityCdnUrl: host.communityCdnUrl() || undefined,
  }));

  const renderOpts: CardRenderOptions = {
    locale: options.locale,
    assetsBaseUrl,
    cdnUrl,
    communityCdnUrl,
    eager: options.eager,
    qrNonce: false,
    ...(options.commonCard ? { commonCard: options.commonCard } : {}),
    ...(options.onArtStatus ? { onArtStatus: options.onArtStatus } : {}),
  };
  if (options.footerCredit !== undefined) {
    renderOpts.footerCredit = options.footerCredit;
  }

  const handle = renderCardElement(cardData, renderOpts, doc);
  handle.element.style.position = 'absolute';
  handle.element.style.inset = '0';
  handle.element.style.height = '100%';
  handle.element.style.borderRadius = 'inherit';
  container.replaceChildren(handle.element);
  return handle;
}

/**
 * Waits for card fonts, artwork/frame assets, and a final relayout pass before
 * screenshotting a live-rendered card handle.
 */
export async function waitForRenderedCardReady(
  handle: RenderedCardHandle | null,
  doc: Document,
  host: HostService,
  isAlive: () => boolean,
): Promise<boolean> {
  const assetsBaseUrl = untracked(() => host.siteUrl('/assets/card-renderer'));
  await ensureCardFontsLoaded(assetsBaseUrl, doc);
  if (handle) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      handle.ready,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 3000);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
  }
  if (!isAlive()) return false;
  if (doc.fonts?.ready) {
    await doc.fonts.ready;
  }
  if (!isAlive()) return false;
  handle?.relayout();
  return true;
}
