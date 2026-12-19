import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { sanitizeSafeBaseUrl } from '../../core/http/safe-url';
import { AC_ICONS, BRAND_ICONS, FA_ICON_MAP, type AcIconName } from './icon-data.generated';

export { AC_ICONS, type AcIconName };

export type ResolvedIcon =
  | { kind: 'glyph'; classes: string }
  | { kind: 'inline'; name: AcIconName; spin: boolean }
  | { kind: 'sprite'; name: string; spin: boolean };

type IconViewModel =
  | { kind: 'glyph'; classes: string }
  | { kind: 'inline'; spin: boolean; brand: boolean; markup: SafeHtml }
  | { kind: 'sprite'; spin: boolean; href: string };

const FA_STYLE_OR_SIZE =
  /^(fa|fas|far|fab|fa-(solid|regular|brands|light|thin|duotone|sharp|fw|xs|sm|lg|[0-9]+x|spin|pulse|beat|fade|flip|shake|bounce|inverse|border|pull-left|pull-right|stack|stack-1x|stack-2x|ul|li))$/i;
const SAFE_CLASS_TOKEN = /^[a-z0-9_-]+$/i;
const SAFE_ICON_NAME = /^[a-z0-9-]+$/;
const MAX_INLINE_CACHE = 500;

const inlineMarkupCache = new Map<AcIconName, SafeHtml>();

function isSafeSpriteName(name: string): boolean {
  return SAFE_ICON_NAME.test(name) && !Object.hasOwn(Object.prototype, name);
}

function sanitizeBaseUrl(raw: string): string {
  return sanitizeSafeBaseUrl(raw);
}

/**
 * Resolves a Lucide name, a sprite symbol name, an Altered glyph (`fak fa-...`), or a legacy
 * Font Awesome class string (`fa-solid fa-house`) stored in DB navigation/footer config.
 */
export function resolveIcon(raw: string): ResolvedIcon | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/(^|\s)(fak|fa-kit)(\s|$)/i.test(trimmed)) {
    const classes = trimmed
      .split(/\s+/)
      .filter((t) => SAFE_CLASS_TOKEN.test(t))
      .map((t) => (/^fa-(spin|pulse)$/i.test(t) ? 'ac-icon--spin' : t));
    return classes.length ? { kind: 'glyph', classes: classes.join(' ') } : null;
  }

  if (!trimmed.includes(' ') && !trimmed.startsWith('fa-')) {
    if (Object.hasOwn(AC_ICONS, trimmed)) return { kind: 'inline', name: trimmed as AcIconName, spin: false };
    return isSafeSpriteName(trimmed) ? { kind: 'sprite', name: trimmed, spin: false } : null;
  }

  const tokens = trimmed.split(/\s+/);
  let spin = false;
  let candidate: string | null = null;
  for (const cls of tokens) {
    if (/^fa-(spin|pulse)$/i.test(cls)) {
      spin = true;
      continue;
    }
    if (FA_STYLE_OR_SIZE.test(cls)) continue;
    if (cls.startsWith('fa-') && candidate === null) {
      const fa = cls.slice(3);
      candidate = Object.hasOwn(FA_ICON_MAP, fa) ? (FA_ICON_MAP as Record<string, string>)[fa] : fa;
    }
  }
  if (!candidate) return null;
  if (Object.hasOwn(AC_ICONS, candidate)) return { kind: 'inline', name: candidate as AcIconName, spin };
  return isSafeSpriteName(candidate) ? { kind: 'sprite', name: candidate, spin } : null;
}

/**
 * Resolves a Lucide name or legacy Font Awesome class string to a Lucide/Simple Icons name,
 * or `null` when empty or unsafe.
 */
export function resolveIconName(raw: string): string | null {
  const res = resolveIcon(raw);
  return res && res.kind !== 'glyph' ? res.name : null;
}

/**
 * `<ac-icon name="trash-2" />`: renders `<svg class="ac-icon">` (design-system/css/components/icon.css),
 * falls back to `<use href=".../design-system/icons/sprite.svg#..." />` for the full Lucide set,
 * and leaves Altered glyph font classes (`fak` / `fa-kit`) as `<i>` elements.
 * The host element is `display: contents`, so the SVG or glyph is the box layouts see.
 */
@Component({
  selector: 'ac-icon',
  host: {
    'aria-hidden': 'true',
  },
  templateUrl: './icon.html',
  styleUrl: './icon.scss',
})
export class AcIcon {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly bootstrap = inject(SiteBootstrapService, { optional: true });
  readonly name = input.required<AcIconName | (string & {})>();
  readonly size = input<number>(16);
  readonly strokeWidth = input<number>(2);
  readonly spin = input<boolean>(false);

  protected readonly safeSize = computed(() => {
    const n = this.size();
    return Number.isFinite(n) && n > 0 ? n : 16;
  });

  protected readonly safeStrokeWidth = computed(() => {
    const n = this.strokeWidth();
    return Number.isFinite(n) && n >= 0 ? n : 2;
  });

  protected readonly sizePx = computed(() => `${this.safeSize()}px`);
  protected readonly strokePx = computed(() => `${this.safeStrokeWidth()}px`);

  protected readonly vm = computed<IconViewModel | null>(() => {
    const resolved = resolveIcon(this.name());
    if (!resolved) return null;
    const forceSpin = this.spin();
    if (resolved.kind === 'glyph') {
      const classes =
        forceSpin && !resolved.classes.split(/\s+/).includes('ac-icon--spin')
          ? `${resolved.classes} ac-icon--spin`
          : resolved.classes;
      return { kind: 'glyph', classes };
    }
    if (resolved.kind === 'inline') {
      return {
        kind: 'inline',
        spin: forceSpin || resolved.spin,
        brand: BRAND_ICONS.has(resolved.name),
        markup: this.trustInlineMarkup(resolved.name),
      };
    }
    const base = sanitizeBaseUrl(this.bootstrap?.baseUrl?.() ?? '');
    const version = this.bootstrap?.spriteVersion?.() ?? '';
    const qs = version ? `?v=${encodeURIComponent(version)}` : '';
    return {
      kind: 'sprite',
      spin: forceSpin || resolved.spin,
      href: `${base}/design-system/icons/sprite.svg${qs}#${resolved.name}`,
    };
  });

  private trustInlineMarkup(name: AcIconName): SafeHtml {
    const cached = inlineMarkupCache.get(name);
    if (cached !== undefined) return cached;
    if (inlineMarkupCache.size >= MAX_INLINE_CACHE) {
      const oldest = inlineMarkupCache.keys().next().value;
      if (oldest !== undefined) inlineMarkupCache.delete(oldest);
    }
    const safe = this.sanitizer.bypassSecurityTrustHtml(AC_ICONS[name]);
    inlineMarkupCache.set(name, safe);
    return safe;
  }
}
