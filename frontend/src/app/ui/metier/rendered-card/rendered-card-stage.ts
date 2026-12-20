import type { CardRenderData, CardRenderOptions } from '@ac/card-renderer';
import {
  ensureCardFontsLoaded,
  renderCardElement,
  type RenderedCardHandle,
} from '@ac/card-renderer/dom';
import type { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';

export interface MountCardStageOptions {
  locale: string;
  eager: boolean;
  footerCredit?: string;
}

/**
 * Mounts a live `@ac/card-renderer` face into an Angular host stage container using
 * bootstrap CDN/asset origins and uniform full-bleed positioning.
 */
export function mountRenderedCardStage(
  container: HTMLElement,
  doc: Document,
  bootstrap: SiteBootstrapService,
  cardData: CardRenderData,
  options: MountCardStageOptions,
): RenderedCardHandle {
  const assetsBaseUrl = bootstrap.siteUrl('/assets/card-renderer');
  const cdnUrl = bootstrap.cdnUrl() || undefined;
  const communityCdnUrl = bootstrap.services().communityCdn?.replace(/\/+$/, '') || cdnUrl;

  const renderOpts: CardRenderOptions = {
    locale: options.locale,
    assetsBaseUrl,
    cdnUrl,
    communityCdnUrl,
    eager: options.eager,
    qrNonce: false,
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
  bootstrap: SiteBootstrapService,
  isAlive: () => boolean,
): Promise<boolean> {
  const assetsBaseUrl = bootstrap.siteUrl('/assets/card-renderer');
  await ensureCardFontsLoaded(assetsBaseUrl);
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
