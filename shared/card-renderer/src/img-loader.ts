import { communitySetLogoUrl, setOfReference } from './cdn';
import { OFFICIAL_SET_LOGOS } from './frames';
import type { CardRenderData, CardRenderOptions } from './types';

export function resolveBlobOrUrl(
  source: File | Blob | string | null | undefined,
): { url: string; revoke: boolean } | null {
  if (!source) return null;
  if (typeof source === 'string') return { url: source, revoke: false };
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return { url: URL.createObjectURL(source), revoke: true };
  }
  return null;
}

export function attachImgFallback(
  img: HTMLImageElement,
  sources: string[],
  onDone?: (loadedSrc: string | null) => void,
): () => void {
  let idx = 0;
  let currentSrc: string | null = null;
  let done = false;
  let aborted = false;
  const clearHandlers = () => {
    img.onload = null;
    img.onerror = null;
  };
  const commit = (loadedSrc: string | null) => {
    if (done || aborted) return;
    done = true;
    clearHandlers();
    img.classList.remove('is-loading');
    if (loadedSrc === null) {
      img.classList.add('is-broken');
    } else {
      img.classList.remove('is-broken');
    }
    onDone?.(loadedSrc);
  };
  const finish = (loadedSrc: string | null) => {
    if (done || aborted) return;
    if (loadedSrc !== null && img.naturalWidth > 0 && typeof img.decode === 'function') {
      void img.decode().catch(() => undefined).finally(() => commit(loadedSrc));
      return;
    }
    commit(loadedSrc);
  };
  const tryNext = () => {
    if (aborted) return;
    if (idx >= sources.length) {
      finish(null);
      return;
    }
    const next = sources[idx++];
    if (!next) {
      tryNext();
      return;
    }
    currentSrc = next;
    img.src = next;
    if (img.complete && img.naturalWidth > 0) {
      finish(currentSrc);
    }
  };
  img.onload = () => finish(currentSrc);
  img.onerror = () => {
    if (aborted) return;
    if (idx < sources.length) {
      tryNext();
    } else {
      finish(null);
    }
  };
  tryNext();
  return () => {
    aborted = true;
    clearHandlers();
  };
}

export function resolveSetLogoChain(
  card: CardRenderData,
  options: CardRenderOptions,
  baseAssets: string,
): {
  sources: string[];
  customUrl: string | null;
  revokeUrl?: string;
} {
  const custom = resolveBlobOrUrl(options.setLogoSource);
  if (custom) {
    return {
      sources: [custom.url],
      customUrl: custom.url,
      revokeUrl: custom.revoke ? custom.url : undefined,
    };
  }
  const communityLogo = communitySetLogoUrl(card.set, {
    cdnUrl: options.cdnUrl,
    communityCdnUrl: options.communityCdnUrl,
  });
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? '')).toUpperCase();
  const sources: string[] = [];
  if (communityLogo) sources.push(communityLogo);
  if (setRef && OFFICIAL_SET_LOGOS.has(setRef)) {
    sources.push(`${baseAssets}/logos/${setRef}.svg`);
  }
  sources.push(`${baseAssets}/logos/Altered-Swirl.svg`);
  return { sources, customUrl: communityLogo };
}
