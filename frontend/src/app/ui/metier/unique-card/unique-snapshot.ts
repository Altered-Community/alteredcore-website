import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';

/** Size of a printed card image (Altered-Card-Renderer, the CDN's card images). */
export const SNAPSHOT_WIDTH = 744;
export const SNAPSHOT_HEIGHT = 1039;
/** Snapshots kept as object URLs; the oldest is revoked past this. */
const CACHE_SIZE = 40;

/**
 * PNG of a drawn unique card (`ac-unique-card`), so that "Copy image" / "Save image" give the whole card and not
 * its illustration alone: the face is a stack of the illustration, the frame and text, not one image.
 * The node is drawn with html-to-image (SVG foreignObject on a canvas), loaded on first use. The CDN sends
 * `Access-Control-Allow-Origin: *`, so the illustration does not taint the canvas. Only the printed-card fonts are
 * embedded, not every `@font-face` of the page.
 */
@Service()
export class AcUniqueSnapshot {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private fontCss?: Promise<string>;
  private preloaded = false;
  private readonly cache = new Map<string, Promise<string | null>>();
  private readonly refCounts = new Map<string, number>();
  /** Evicted entries still displayed by mounted tiles; revoked once their refCount drops to 0. */
  private readonly pendingRevoke = new Map<string, Set<Promise<string | null>>>();

  /** Marks `key` as actively referenced by a mounted tile so eviction defers `URL.revokeObjectURL()`. */
  acquire(key: string): void {
    if (!key) return;
    this.refCounts.set(key, (this.refCounts.get(key) ?? 0) + 1);
  }

  /** Releases one active reference to `key`, revoking any deferred evicted object URLs when count hits 0. */
  release(key: string): void {
    if (!key) return;
    const next = (this.refCounts.get(key) ?? 0) - 1;
    if (next > 0) {
      this.refCounts.set(key, next);
      return;
    }
    this.refCounts.delete(key);
    const deferred = this.pendingRevoke.get(key);
    if (!deferred) return;
    this.pendingRevoke.delete(key);
    for (const pending of deferred) {
      this.revokeWhenReady(pending);
    }
  }

  /** Object URL of the PNG, or null when the card could not be drawn. Same key, same promise. */
  snapshot(key: string, node: HTMLElement): Promise<string | null> {
    const hit = this.cache.get(key);
    if (hit) {
      // Most recently used last.
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const pending = this.draw(node).catch(() => null);
    this.cache.set(key, pending);
    // A failure is not cached: the next hover tries again (an illustration that was still loading).
    void pending.then((url) => {
      if (!url && this.cache.get(key) === pending) this.cache.delete(key);
    });
    this.evict();
    return pending;
  }

  /** Eagerly loads `html-to-image` and embedded card fonts in the background so right-click / copy is instant. */
  preload(): void {
    if (this.preloaded || typeof window === 'undefined' || typeof fetch !== 'function') return;
    this.preloaded = true;
    void import('html-to-image').catch(() => undefined);
    void this.fonts().catch(() => undefined);
  }

  /** Returns the PNG `Blob` for a unique card node, reusing the cached snapshot when available. */
  async snapshotBlob(key: string, node: HTMLElement): Promise<Blob | null> {
    this.acquire(key);
    try {
      const url = await this.snapshot(key, node);
      if (!url) return null;
      try {
        const res = await fetch(url);
        return res.ok ? await res.blob() : null;
      } catch {
        return null;
      }
    } finally {
      this.release(key);
    }
  }

  private evict(): void {
    while (this.cache.size > CACHE_SIZE) {
      const [oldest, url] = this.cache.entries().next().value as [string, Promise<string | null>];
      this.cache.delete(oldest);
      if ((this.refCounts.get(oldest) ?? 0) > 0) {
        let deferred = this.pendingRevoke.get(oldest);
        if (!deferred) {
          deferred = new Set();
          this.pendingRevoke.set(oldest, deferred);
        }
        deferred.add(url);
      } else {
        this.revokeWhenReady(url);
      }
    }
  }

  private revokeWhenReady(pending: Promise<string | null>): void {
    void pending.then((u) => {
      if (u) URL.revokeObjectURL(u);
    });
  }

  /**
   * The face is laid out in `cqw`: a copy of it in a hidden 744 px box gets the printed card's layout (line breaks,
   * sizes), instead of the small tile's scaled up.
   */
  private async draw(node: HTMLElement): Promise<string | null> {
    const [{ toBlob }, fontEmbedCSS] = await Promise.all([import('html-to-image'), this.fonts()]);
    const box = this.doc.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText =
      `position:fixed;left:-10000px;top:0;width:${SNAPSHOT_WIDTH}px;height:${SNAPSHOT_HEIGHT}px;` +
      'overflow:hidden;opacity:0;z-index:-1;pointer-events:none;contain:layout paint;';
    const copy = node.cloneNode(true) as HTMLElement;
    copy.querySelector('.snapshot')?.remove();
    // Ensure hoisted Adobe RGB SVG filter is present inside the isolated clone for html-to-image foreignObject.
    if (copy.querySelector('[data-art-color-fix="adobe-rgb"]') && !copy.querySelector('#ac-cr-adobe-rgb')) {
      const filterDefs = this.doc.getElementById('ac-cr-adobe-rgb-defs');
      if (filterDefs) {
        copy.insertBefore(filterDefs.cloneNode(true), copy.firstChild);
      }
    }
    box.append(copy);
    // Attach to document.body (or the enclosing ShadowRoot if any), never inside a card tile whose
    // CSS transform / containment turns `position: fixed` into a local containing block and flashes
    // the full-size 744x1039 clone on the left side of the viewport.
    const root = node.getRootNode();
    const mount = root instanceof ShadowRoot ? root : this.doc.body;
    mount.appendChild(box);
    try {
      await Promise.all([...copy.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)));
      // html-to-image copies an <svg> as is, without its children's computed styles: the QR code's class fills.
      const win = this.doc.defaultView;
      if (win) {
        for (const el of copy.querySelectorAll<SVGElement>('svg *')) el.style.fill = win.getComputedStyle(el).fill;
      }
      const blob = await toBlob(copy, { fontEmbedCSS, width: SNAPSHOT_WIDTH, height: SNAPSHOT_HEIGHT, pixelRatio: 1 });
      return blob ? URL.createObjectURL(blob) : null;
    } finally {
      box.remove();
    }
  }

  private fonts(): Promise<string> {
    this.fontCss ??= import('@ac/card-renderer/export')
      .then((m) => m.buildEmbeddedFontCss(this.bootstrap.siteUrl('/assets/card-renderer')))
      .catch((e: unknown) => {
        this.fontCss = undefined;
        throw e;
      });
    return this.fontCss;
  }
}

/** Whether the current browser / context supports writing PNG images to the system clipboard. */
export function canCopyImageToClipboard(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  );
}

/** Copies a PNG blob to the system clipboard; returns `false` when ClipboardItem is unavailable or rejected. */
export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (!canCopyImageToClipboard()) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
    return true;
  } catch {
    return false;
  }
}
