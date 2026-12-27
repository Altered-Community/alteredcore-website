import { Component, DestroyRef, ElementRef, Service, afterRenderEffect, computed, effect, inject, input, linkedSignal, output, signal, untracked, viewChild, type OnDestroy, type OnInit } from '@angular/core';
import { cardBackUrl, cardImageSources } from '../card-art-urls';
import type { Locale } from '../card-models';
import { factionColor } from '../factions';
import { hostConfig, type LocalArt } from '../../../core/host/host-config';
import { scroller } from '../../../core/host/scroller';
import { cardLocale } from '../../../core/i18n/locale-state';
import { LruCache } from '../../../core/lru-cache';

/**
 * Images the CDN does not have, for the session: a promo hero has no frameless art, and each new portrait (the editor
 * renders its bar again with every view) would ask for it again, and flash, before the next source. Only the sources
 * tried before one that loaded: offline, where every source fails, nothing is remembered.
 */
const missingSources = new LruCache<string, true>(4000);

export function resetMissingSourcesForTests(): void {
  missingSources.clear();
}

/**
 * Card / hero visual with lazy loading and a fallback chain; hatch placeholder in the faction colour,
 * or a plain light grey one without text when `neutral` (card tiles: it flashes less while scrolling).
 * No `decoding="async"`: with ~30 images on screen, Chrome rasters some tiles before their image is
 * decoded and never redraws them, so a loaded card stays blank until it is scrolled away and back.
 */
@Component({
  selector: 'ac-card-art',
  host: {
    '[class.ac-hatch]': '!neutral()',
    '[class.neutral]': 'neutral()',
    '[style.background-color]': 'neutral() ? null : tint()',
    '[class.loaded]': 'loaded()',
    '[class.instant]': 'instant()',
  },
  templateUrl: './card-art.html',
  styleUrl: './card-art.scss',
})
export class AcCardArt implements OnInit, OnDestroy {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly viewport = inject(AcViewportLoader);
  private readonly inputsReady = signal(false);
  /** Art starts downloading once the tile is ~1.5 screens from the viewport (or immediately when eager). */
  private readonly inView = signal(false);
  private observing = false;
  readonly reference = input.required<string>();
  readonly locale = input<Locale | string | null>(null);
  readonly faction = input<string | null | undefined>(null);
  readonly placeholder = input($localize`:@@ui.cardArt.placeholder:Visuel de la carte`);
  readonly eager = input(false);
  /** Light grey placeholder, no hatch, no faction colour, no text. */
  readonly neutral = input(false);
  readonly position = input('center');
  /** When true, prefer community CDN renders over the official Equinox CDN. */
  readonly hasCommunityImages = input(false);
  /** Cache-buster version for community renders. */
  readonly imageVersion = input(0);
  /** Replaces the fallback chain derived from `reference`. */
  readonly sources = input<string[] | null>(null);
  /** Emits when a real card/artwork URL (not `cardBackUrl()`) loads. */
  readonly imageLoaded = output<void>();
  /** Emits once per source chain when every real URL fails and only `cardBackUrl()` (or nothing) remains. */
  readonly imageMissing = output<void>();

  /** Compared by value: a parent that rebuilds the same list must not retry sources that already failed. */
  private readonly chain = computed(
    () =>
      this.sources() ??
      cardImageSources(this.reference(), (this.locale() as Locale | null) ?? cardLocale(), {
        hasCommunityImages: this.hasCommunityImages(),
        imageVersion: this.imageVersion(),
      }),
    {
      equal: (a, b) => a.length === b.length && a.every((src, i) => src === b[i]),
    },
  );
  private readonly attempt = linkedSignal({
    source: this.chain,
    computation: (chain) => Math.max(0, chain.findIndex((src) => !missingSources.get(src))),
  });
  private readonly missingEmitted = linkedSignal({ source: this.chain, computation: () => false });
  private readonly url = computed(() => this.chain()[this.attempt()] ?? null);
  /**
   * The device's answer for `url` when the page keeps images there. Once per URL: an image shown from the CDN is not
   * replaced, which would make it flash, when the device answers late.
   */
  private readonly fromDevice = signal<{ url: string; src: string | null } | null>(null);
  protected readonly src = computed(() => {
    const url = this.url();
    const art = localArtFor(url);
    if (!url || !art) return url;
    const answer = this.fromDevice();
    return answer?.url === url ? (answer.src ?? url) : art.get(url);
  });
  /**
   * Reset with the displayed src only: a new image shows the placeholder until it loads, while an <img> that keeps
   * its src never fires `load` again (a unique whose card object is replaced once its effect arrives).
   */
  protected readonly loaded = linkedSignal({ source: this.src, computation: () => false });
  private readonly loadedEmitted = linkedSignal({ source: this.src, computation: () => false });
  /** True once a real card/artwork image (not `cardBackUrl()`) has successfully loaded. */
  readonly hasImage = computed(() => this.inputsReady() && this.loaded() && !this.isFallbackUrl(this.src()));
  protected readonly tint = computed(() => factionColor(this.faction()));
  /** Eager art is in the first render: no frame of placeholder before it. */
  protected readonly visible = computed(() => this.eager() || this.inView());
  private readonly img = viewChild<ElementRef<HTMLImageElement>>('img');
  /**
   * Eager art already in the browser's cache (the same hero after the editor's view changed, which renders the page
   * again): shown at once, without the placeholder and the fade of an image that downloads.
   */
  protected readonly instant = linkedSignal({ source: this.src, computation: () => false });

  private isFallbackUrl(url: string | null): boolean {
    return !url || url === cardBackUrl();
  }

  constructor() {
    effect(() => {
      const url = this.url();
      const art = localArtFor(url);
      if (!url || !art || !this.visible() || untracked(this.fromDevice)?.url === url) return;
      const answer = (src: string | null) => {
        if (this.url() === url) this.fromDevice.set({ url, src });
      };
      const known = art.get(url);
      if (known) answer(known);
      else art.lookup(url).then(answer, () => answer(null));
    });
    afterRenderEffect(() => {
      const cur = this.url();
      if (this.isFallbackUrl(cur) && !this.missingEmitted()) {
        this.missingEmitted.set(true);
        this.imageMissing.emit();
      }
    });
    afterRenderEffect(() => {
      if (this.eager() || this.inView()) {
        if (this.observing) {
          this.viewport.unobserve(this.host.nativeElement);
          this.observing = false;
        }
        return;
      }
      if (!this.observing) {
        this.observing = true;
        this.viewport.observe(this.host.nativeElement, () => {
          this.observing = false;
          this.inView.set(true);
        });
      }
    });
    // Eager art only (portraits): the tiles of a grid load lazily and keep their fade, without this check each.
    afterRenderEffect(() => {
      if (!this.eager()) return;
      const img = this.img()?.nativeElement;
      if (!img || this.loaded() || !img.complete || !img.naturalWidth) return;
      this.instant.set(true);
      this.loaded.set(true);
      this.reportLoaded();
    });
  }

  ngOnInit(): void {
    this.inputsReady.set(true);
  }

  ngOnDestroy(): void {
    this.observing = false;
    this.viewport.unobserve(this.host.nativeElement);
  }

  protected onImgLoad(): void {
    this.loaded.set(true);
    const url = this.url();
    if (url && url === this.src()) localArtFor(url)?.keep(url);
    this.reportLoaded();
  }

  private reportLoaded(): void {
    if (this.isFallbackUrl(this.src()) || this.loadedEmitted()) return;
    this.loadedEmitted.set(true);
    for (const src of this.chain().slice(0, this.attempt())) missingSources.set(src, true);
    this.imageLoaded.emit();
  }

  next(): void {
    const nextIdx = this.attempt() + 1;
    this.attempt.set(nextIdx);
    const nextUrl = this.chain()[nextIdx] ?? null;
    if (this.isFallbackUrl(nextUrl) && !this.missingEmitted()) {
      this.missingEmitted.set(true);
      this.imageMissing.emit();
    }
  }

  /** Captures the currently displayed card or artwork image as a PNG Blob (for clipboard copy). */
  async captureBlob(): Promise<Blob | null> {
    const img = this.img()?.nativeElement;
    const url = img?.currentSrc || this.src();
    if (!url || !this.hasImage()) return null;

    if (typeof fetch === 'function') {
      for (const init of [{ mode: 'cors' as const }, { mode: 'cors' as const, cache: 'reload' as const }]) {
        try {
          const res = await fetch(url, init);
          if (res.ok) {
            const raw = await res.blob();
            if (raw.type === 'image/png') return raw;
            const converted = await blobToPng(raw);
            if (converted) return converted;
          }
        } catch {
          // Retry with cache reload on no-CORS disk cache hit, then fall back to direct canvas
        }
      }
    }

    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      return imageToPng(img);
    }
    return null;
  }
}

/** The device's images, for one of the CDN's only (the card back comes with the application). */
function localArtFor(url: string | null): LocalArt | null {
  return url && url !== cardBackUrl() && /^https?:/.test(url) ? hostConfig().localArt : null;
}

function imageToPng(img: HTMLImageElement): Promise<Blob | null> {
  if (typeof document === 'undefined' || !img.naturalWidth || !img.naturalHeight) {
    return Promise.resolve(null);
  }
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  try {
    ctx.drawImage(img, 0, 0);
    return new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/png');
      } catch {
        resolve(null);
      }
    });
  } catch {
    return Promise.resolve(null);
  }
}

function blobToPng(blob: Blob): Promise<Blob | null> {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  const objectUrl = URL.createObjectURL(blob);
  return new Promise<Blob | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      void imageToPng(img).then((png) => {
        URL.revokeObjectURL(objectUrl);
        resolve(png);
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

/**
 * One IntersectionObserver shared by every card visual. Art loads when a tile has stayed within
 * the lookahead zone for DWELL_MS, so tiles skipped by a fast flick never download their image.
 */
const DWELL_MS = 150;
/** Art loads up to half a screen above and a screen and a half below the viewport… */
const LOOKAHEAD = '50% 0px 150% 0px';
/**
 * …or half a screen below on a slow connection (3G or slower, or data saver): there, the art of the next screens
 * takes the bandwidth of the art on screen, seconds later on a 3G network.
 */
const SLOW_LOOKAHEAD = '0px 0px 50% 0px';

function slowNetwork(): boolean {
  const connection = (globalThis.navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } } | undefined)?.connection;
  return !!connection && (connection.saveData === true || ['slow-2g', '2g', '3g'].includes(connection.effectiveType ?? ''));
}

/**
 * True when `el` must be observed against the viewport (`root: null`) rather than `root`:
 * - no custom scroll container is configured (`root === null`);
 * - `el` lives inside a `.cdk-overlay-container` (`position: fixed`, whose containing block is
 *   the viewport even when hosted inside a ShadowRoot under `root`);
 * - `el` is not a shadow-including descendant of `root`.
 */
function usesViewportObserver(el: Element, root: HTMLElement | null): boolean {
  if (!root) return true;
  let cur: Element | null = el;
  while (cur) {
    if (cur.closest('.cdk-overlay-container')) return true;
    if (root.contains(cur)) return false;
    const rootNode = cur.getRootNode();
    cur = rootNode instanceof ShadowRoot ? rootNode.host : null;
  }
  return true;
}

@Service()
export class AcViewportLoader {
  private readonly destroyRef = inject(DestroyRef);
  private readonly callbacks = new Map<Element, () => void>();
  private readonly timers = new Map<Element, ReturnType<typeof setTimeout>>();
  private readonly observedBy = new Map<Element, IntersectionObserver>();
  private scrollerObserver?: IntersectionObserver;
  private scrollerRoot: HTMLElement | null = null;
  private viewportObserver?: IntersectionObserver;

  constructor() {
    this.destroyRef.onDestroy(() => {
      for (const t of this.timers.values()) clearTimeout(t);
      this.timers.clear();
      this.callbacks.clear();
      this.observedBy.clear();
      this.scrollerObserver?.disconnect();
      this.scrollerObserver = undefined;
      this.scrollerRoot = null;
      this.viewportObserver?.disconnect();
      this.viewportObserver = undefined;
    });
  }

  private createObserver(root: HTMLElement | null): IntersectionObserver {
    return new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target;
          clearTimeout(this.timers.get(el));
          this.timers.delete(el);
          if (!e.isIntersecting) continue;
          this.timers.set(
            el,
            setTimeout(() => {
              this.callbacks.get(el)?.();
              this.unobserve(el);
            }, DWELL_MS),
          );
        }
      },
      { root, rootMargin: slowNetwork() ? SLOW_LOOKAHEAD : LOOKAHEAD },
    );
  }

  observe(el: Element, onVisible: () => void): void {
    if (typeof IntersectionObserver === 'undefined') {
      onVisible();
      return;
    }
    const prev = this.observedBy.get(el);
    if (prev) {
      prev.unobserve(el);
      this.observedBy.delete(el);
    }
    const root = scroller();
    let targetObserver: IntersectionObserver;
    if (usesViewportObserver(el, root)) {
      this.viewportObserver ??= this.createObserver(null);
      targetObserver = this.viewportObserver;
    } else {
      if (this.scrollerRoot !== root) {
        this.scrollerObserver?.disconnect();
        this.scrollerObserver = undefined;
        this.scrollerRoot = root;
      }
      this.scrollerObserver ??= this.createObserver(root);
      targetObserver = this.scrollerObserver;
    }
    this.callbacks.set(el, onVisible);
    this.observedBy.set(el, targetObserver);
    targetObserver.observe(el);
  }

  unobserve(el: Element): void {
    clearTimeout(this.timers.get(el));
    this.timers.delete(el);
    this.callbacks.delete(el);
    const obs = this.observedBy.get(el);
    if (obs) {
      obs.unobserve(el);
      this.observedBy.delete(el);
    }
  }
}
