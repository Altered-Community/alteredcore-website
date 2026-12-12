import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';
import { assetUrl } from '../../../core/asset-url';

/** Size of a printed card image (Altered-Card-Renderer, the CDN's card images). */
export const SNAPSHOT_WIDTH = 744;
export const SNAPSHOT_HEIGHT = 1039;
/** Snapshots kept as object URLs; the oldest is revoked past this. */
const CACHE_SIZE = 40;

const FONTS = [
  { family: 'Altered Haptic', weight: 400, file: 'HapticPro-Regular.woff2' },
  { family: 'Altered Haptic', weight: 800, file: 'HapticPro-Extrabold.woff2' },
  { family: 'Altered Icons', weight: 400, file: 'alteredicons.woff2' },
  { family: 'Altered Circled', weight: 400, file: 'NotoSansSymbols-circled.woff2' },
];

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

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
    const url = await this.snapshot(key, node);
    if (!url) return null;
    try {
      const res = await fetch(url);
      return res.ok ? await res.blob() : null;
    } catch {
      return null;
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
    this.fontCss ??= Promise.all(
      FONTS.map(async (f) => {
        const res = await fetch(assetUrl(`assets/unique-card/fonts/${f.file}`));
        if (!res.ok) throw new Error(`${f.file}: ${res.status}`);
        const src = await dataUrl(await res.blob());
        return `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(${src}) format('woff2');}`;
      }),
    )
      .then((rules) => rules.join('\n'))
      .catch((e: unknown) => {
        this.fontCss = undefined;
        throw e;
      });
    return this.fontCss;
  }
}

/** Copies a PNG blob to the system clipboard; returns `false` when ClipboardItem is unavailable or rejected. */
export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
    return true;
  } catch {
    return false;
  }
}
