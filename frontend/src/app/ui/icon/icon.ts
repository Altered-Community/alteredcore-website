import { Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { AC_ICONS, BRAND_ICONS, FA_ICON_MAP, type AcIconName } from "./icon-data.generated";

export { AC_ICONS, type AcIconName };

export type ResolvedIcon =
  | { kind: 'glyph'; classes: string }
  | { kind: 'inline'; name: AcIconName; spin: boolean }
  | { kind: 'sprite'; name: string; spin: boolean };

const FA_STYLE_OR_SIZE =
  /^(fa|fas|far|fab|fa-(solid|regular|brands|light|thin|duotone|sharp|fw|xs|sm|lg|[0-9]+x|spin|pulse|beat|fade|flip|shake|bounce|inverse|border|pull-left|pull-right|stack|stack-1x|stack-2x|ul|li))$/i;
const SAFE_CLASS_TOKEN = /^[a-z0-9_-]+$/i;
const SAFE_ICON_NAME = /^[a-z0-9-]+$/;

const cache = new Map<string, SafeHtml>();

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
    if (trimmed in AC_ICONS) return { kind: 'inline', name: trimmed as AcIconName, spin: false };
    return SAFE_ICON_NAME.test(trimmed) ? { kind: 'sprite', name: trimmed, spin: false } : null;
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
      candidate = (FA_ICON_MAP as Record<string, string>)[fa] ?? fa;
    }
  }
  if (!candidate) return null;
  if (candidate in AC_ICONS) return { kind: 'inline', name: candidate as AcIconName, spin };
  return SAFE_ICON_NAME.test(candidate) ? { kind: 'sprite', name: candidate, spin } : null;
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
    '[innerHTML]': 'svg()',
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

  protected readonly svg = computed(() => {
    const raw = this.name();
    const size = this.size();
    const strokeWidth = this.strokeWidth();
    const forceSpin = this.spin();
    const base = (this.bootstrap?.baseUrl?.() ?? '').replace(/\/+$/, '');
    const key = `${base}|${raw}|${size}|${strokeWidth}|${forceSpin ? 1 : 0}`;
    let out = cache.get(key);
    if (out !== undefined) return out;

    const resolved = resolveIcon(raw);
    if (!resolved) {
      out = this.sanitizer.bypassSecurityTrustHtml('');
    } else if (resolved.kind === 'glyph') {
      const classes =
        forceSpin && !resolved.classes.split(/\s+/).includes('ac-icon--spin')
          ? `${resolved.classes} ac-icon--spin`
          : resolved.classes;
      out = this.sanitizer.bypassSecurityTrustHtml(
        `<i class="${classes}" aria-hidden="true" style="font-size: ${size}px"></i>`,
      );
    } else if (resolved.kind === 'inline') {
      const brand = BRAND_ICONS.has(resolved.name);
      const cls = forceSpin || resolved.spin ? 'ac-icon ac-icon--spin' : 'ac-icon';
      out = this.sanitizer.bypassSecurityTrustHtml(
        `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" ` +
          `fill="${brand ? 'currentColor' : 'none'}" stroke="${brand ? 'none' : 'currentColor'}" ` +
          `stroke-linecap="round" stroke-linejoin="round" ` +
          `style="--ac-icon-size: ${size}px; --ac-icon-stroke: ${strokeWidth}px">${AC_ICONS[resolved.name]}</svg>`,
      );
    } else {
      const cls = forceSpin || resolved.spin ? 'ac-icon ac-icon--spin' : 'ac-icon';
      out = this.sanitizer.bypassSecurityTrustHtml(
        `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" ` +
          `style="--ac-icon-size: ${size}px; --ac-icon-stroke: ${strokeWidth}px">` +
          `<use href="${base}/design-system/icons/sprite.svg#${resolved.name}"></use></svg>`,
      );
    }
    cache.set(key, out);
    return out;
  });
}
