/**
 * Generic light/dark theme adapter, Chart.js live-theme plugin, and sticky-tabbar scroll
 * stabilizer for legacy dark-palette CMS pages rendered inside `<ac-rich-content>`.
 */

export interface CmsHtmlAdaptResult {
  readonly html: string;
  readonly adapted: boolean;
}

export interface CmsChartPalette {
  readonly bgCard: string;
  readonly grid: string;
  readonly tipBg: string;
  readonly tipBorder: string;
  readonly text: string;
  readonly sub: string;
  readonly fontFamily: string;
}

type PaletteSlot = 'text' | 'sub' | 'grid' | 'tipBg' | 'tipBorder' | 'bgCard';

type ScaleSection = 'grid' | 'border' | 'ticks' | 'title';

type SlotBinding =
  | { readonly kind: 'tooltip'; readonly key: string; readonly slot: PaletteSlot }
  | { readonly kind: 'legend'; readonly key: string; readonly slot: PaletteSlot }
  | {
      readonly kind: 'scale';
      readonly scaleId: string;
      readonly section: ScaleSection;
      readonly key: string;
      readonly slot: PaletteSlot;
    }
  | { readonly kind: 'dataset'; readonly index: number; readonly key: string; readonly slot: PaletteSlot };

interface ChartScaleLike {
  grid?: Record<string, unknown>;
  border?: Record<string, unknown>;
  ticks?: Record<string, unknown>;
  title?: Record<string, unknown>;
}

interface ChartOptionsLike {
  plugins?: {
    tooltip?: Record<string, unknown>;
    legend?: { labels?: Record<string, unknown> };
  };
  scales?: Record<string, ChartScaleLike | undefined>;
}

interface ChartLike {
  readonly canvas?: HTMLCanvasElement;
  readonly ctx?: CanvasRenderingContext2D;
  readonly options?: ChartOptionsLike;
  readonly config?: {
    readonly _config?: {
      readonly options?: ChartOptionsLike;
      readonly data?: { datasets?: Record<string, unknown>[] };
    };
    readonly options?: ChartOptionsLike;
    clearCache?: () => void;
  };
  readonly data?: {
    datasets?: Record<string, unknown>[];
  };
  update?: (mode?: string) => void;
  destroy?: () => void;
}

interface ChartPluginLike {
  readonly id: string;
  beforeInit?: (chart: ChartLike) => void;
}

interface ChartConstructorLike {
  defaults?: {
    color?: string;
    borderColor?: string;
    font?: { family?: string };
  };
  instances?: Record<string, ChartLike | undefined>;
  registry?: {
    plugins?: {
      get?: (id: string) => unknown;
    };
  };
  register?: (plugin: ChartPluginLike) => void;
}

const DARK_SURFACE_MARKERS: readonly RegExp[] = [
  /#0d1b2a\b/i,
  /#162030\b/i,
  /#1a2840\b/i,
  /#243a56\b/i,
  /rgba\(\s*13\s*,\s*27\s*,\s*42\s*,/i,
];

const DARK_TEXT_MARKERS: readonly RegExp[] = [/#e8edf2\b/i, /#8899aa\b/i];

const STYLE_TAG_RE = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi;
const SCRIPT_SPLIT_RE = /(<script\b[^>]*>[\s\S]*?<\/script>)/gi;
const STYLE_OR_SCRIPT_SPLIT_RE = /(<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>)/gi;
const INLINE_STYLE_ATTR_RE = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const DARK_MODE_HOSTILE_COLOR_RE =
  /^(?:#0{3}|#0{6}|black|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*1(?:\.0+)?\s*\)|#1155cc|#0000ee|#00e|#1a0dab|rgb\(\s*17\s*,\s*85\s*,\s*204\s*\)|rgb\(\s*0\s*,\s*0\s*,\s*238\s*\)|rgb\(\s*26\s*,\s*13\s*,\s*171\s*\))(?:\s*!important)?$/i;

/**
 * Strips inline dark-mode-hostile `color` declarations (e.g. Google Docs pastes such as pure black
 * `#000000` body text or hardcoded dark link blue `#1155cc`) from HTML `style` attributes outside
 * `<script>`/`<style>` blocks so body text and links inherit the active light/dark theme tokens
 * (`--ac-color-text-2` / `--ac-color-link`) instead of losing contrast in dark mode.
 */
function stripDarkModeHostileInlineColors(html: string): string {
  if (!html || !/\bstyle\s*=/i.test(html)) {
    return html;
  }
  return html
    .split(STYLE_OR_SCRIPT_SPLIT_RE)
    .map((chunk, idx) => {
      if (idx % 2 === 1) return chunk;
      return chunk.replace(INLINE_STYLE_ATTR_RE, (full, dbl: string | undefined, sgl: string | undefined) => {
        const quote = dbl !== undefined ? '"' : "'";
        const rawStyle = dbl ?? sgl ?? '';
        if (!/\bcolor\s*:/i.test(rawStyle)) return full;
        let changed = false;
        const kept: string[] = [];
        for (const decl of rawStyle.split(';')) {
          const trimmed = decl.trim();
          if (!trimmed) continue;
          const colon = trimmed.indexOf(':');
          if (colon > 0) {
            const prop = trimmed.slice(0, colon).trim().toLowerCase();
            const val = trimmed.slice(colon + 1).trim();
            if (prop === 'color' && DARK_MODE_HOSTILE_COLOR_RE.test(val)) {
              changed = true;
              continue;
            }
          }
          kept.push(trimmed);
        }
        if (!changed) return full;
        return kept.length > 0 ? `style=${quote}${kept.join('; ')};${quote}` : '';
      });
    })
    .join('');
}

const activeRichHosts = new Set<HTMLElement>();
const chartBindings = new WeakMap<ChartLike, SlotBinding[]>();
const wrappedChartContexts = new WeakSet<CanvasRenderingContext2D>();
let lastAppliedDefaultSub = '';
let lastAppliedDefaultGrid = '';

/** True when a CMS `<style>` block defines the legacy dark-only dashboard palette. */
export function isLegacyDarkCmsStyle(css: string): boolean {
  if (!css || /var\(--ac-cms-/i.test(css) || /:root\[data-theme\s*=/i.test(css)) {
    return false;
  }
  let surfaceHits = 0;
  for (const re of DARK_SURFACE_MARKERS) {
    if (re.test(css)) surfaceHits++;
  }
  if (surfaceHits >= 2) return true;
  if (surfaceHits === 0) return false;
  return DARK_TEXT_MARKERS.some((re) => re.test(css));
}

function remapLegacyDarkCss(css: string): string {
  return css
    .replace(/rgba\(\s*13\s*,\s*27\s*,\s*42\s*,\s*0?\.\d+\s*\)/gi, 'var(--ac-cms-tabbar-bg)')
    .replace(/(\bcolor\s*:\s*)#0d1b2a\b/gi, '$1var(--ac-cms-on-gold)')
    .replace(/#0d1b2a\b/gi, 'var(--ac-cms-bg1)')
    .replace(/#162030\b/gi, 'var(--ac-cms-bg2)')
    .replace(/#1a2840\b/gi, 'var(--ac-cms-bg3)')
    .replace(/#1e2d42\b/gi, 'var(--ac-cms-hover)')
    .replace(/#243a56\b/gi, 'var(--ac-cms-border)')
    .replace(/rgba\(\s*36\s*,\s*58\s*,\s*86\s*,\s*0?\.\d+\s*\)/gi, 'var(--ac-cms-divider)')
    .replace(/#e8edf2\b/gi, 'var(--ac-cms-text)')
    .replace(/#8899aa\b/gi, 'var(--ac-cms-sub)')
    .replace(/#c9a84c\b/gi, 'var(--ac-cms-gold)')
    .replace(/#(?:e3c468|e8c97a)\b/gi, 'var(--ac-cms-gold-text)')
    .replace(/#a8b8c8\b/gi, 'var(--ac-cms-silver)')
    .replace(/#5b9aef\b/gi, 'var(--ac-cms-blue-text)')
    .replace(/#2dd4bf\b/gi, 'var(--ac-cms-teal-text)')
    .replace(/rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.0[4-6]\s*\)/gi, 'var(--ac-cms-hover)')
    .replace(/rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.0[7-9]\s*\)/gi, 'var(--ac-cms-active)')
    .replace(/rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.10?\s*\)/gi, 'var(--ac-cms-btn-bg)')
    .replace(
      /0\s+1px\s+2px\s+rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0?\.3\s*\)\s*,\s*0\s+8px\s+24px\s+rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0?\.35\s*\)/gi,
      'var(--ac-cms-shadow)',
    );
}

/**
 * Rewrites hardcoded dark-only CMS `<style>` blocks (and inline `--fc`/`--color` gold tokens)
 * to semantic `--ac-cms-*` variables that follow the site's light and dark themes.
 */
export function adaptLegacyDarkCmsHtml(html: string): CmsHtmlAdaptResult {
  if (!html) {
    return { html, adapted: false };
  }
  const normalized = stripDarkModeHostileInlineColors(html);
  if (!/<style\b/i.test(normalized)) {
    return { html: normalized, adapted: false };
  }
  let adapted = false;
  let out = normalized.replace(STYLE_TAG_RE, (full, open: string, css: string, close: string) => {
    if (!isLegacyDarkCmsStyle(css)) return full;
    adapted = true;
    return `${open}${remapLegacyDarkCss(css)}${close}`;
  });
  if (!adapted) {
    return { html: normalized, adapted: false };
  }
  // Adapt inline overview-tab gold custom properties outside <script> bodies.
  out = out
    .split(SCRIPT_SPLIT_RE)
    .map((chunk, idx) =>
      idx % 2 === 1 ? chunk : chunk.replace(/(--(?:fc|color)\s*:\s*)#c9a84c\b/gi, '$1var(--ac-cms-gold)'),
    )
    .join('');
  return { html: out, adapted: true };
}

/** Reads the active light/dark Chart.js palette from document tokens. */
export function readCmsChartPalette(doc: Document): CmsChartPalette {
  const root = doc.documentElement;
  const dark = root.getAttribute('data-theme') === 'dark';
  const win = doc.defaultView;
  const cs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(root) : null;
  const tok = (name: string, fallback: string): string => cs?.getPropertyValue(name).trim() || fallback;
  return {
    bgCard: tok('--ac-color-surface', dark ? '#1a2d4c' : '#fafcff'),
    grid: dark ? 'rgba(163, 184, 218, 0.18)' : 'rgba(12, 26, 50, 0.11)',
    tipBg: tok('--ac-color-surface', dark ? '#1a2d4c' : '#ffffff'),
    tipBorder: tok('--ac-color-border', dark ? '#2a4369' : '#d6e8f8'),
    text: tok('--ac-color-text', dark ? '#f2f7ff' : '#0c1a32'),
    sub: tok('--ac-color-text-muted', dark ? '#a3b8da' : '#3f5f94'),
    fontFamily: tok('--ac-font-family', "'Figtree', system-ui, -apple-system, 'Segoe UI', sans-serif"),
  };
}

function normalizeColor(val: unknown): string {
  return typeof val === 'string' ? val.trim().toLowerCase().replace(/\s+/g, '') : '';
}

function classifyLegacyChartColor(
  val: unknown,
  hint: 'text' | 'grid' | 'tipBg' | 'tipBorder' | 'datasetBorder',
): PaletteSlot | null {
  const c = normalizeColor(val);
  if (!c) return null;
  if (c === '#e8edf2') return 'text';
  if (c === '#8899aa' || c === '#888' || c === '#888888') return 'sub';
  if (c === '#243a56' || c === 'rgba(128,128,128,.12)' || c === 'rgba(128,128,128,0.12)') {
    return hint === 'tipBorder' ? 'tipBorder' : 'grid';
  }
  if (c === '#1a2840' || c === '#162030') return 'tipBg';
  if (c === '#0d1b2a') return hint === 'datasetBorder' ? 'bgCard' : 'tipBg';
  // Chart.js 4 normalizes scales before `beforeInit` by copying routed `Chart.defaults` colors
  // onto each scale object; bind those inherited values so live theme toggles update them too.
  if (hint === 'text' && (c === '#666' || c === '#666666' || (lastAppliedDefaultSub && c === lastAppliedDefaultSub))) {
    return 'sub';
  }
  if (
    hint === 'grid' &&
    (c === 'rgba(0,0,0,0.1)' || c === 'rgba(0,0,0,.1)' || (lastAppliedDefaultGrid && c === lastAppliedDefaultGrid))
  ) {
    return 'grid';
  }
  return null;
}

function getChartRawOptions(chart: ChartLike): ChartOptionsLike | undefined {
  return chart.config?._config?.options ?? chart.config?.options ?? chart.options;
}

function getChartRawDatasets(chart: ChartLike): Record<string, unknown>[] | undefined {
  return chart.config?._config?.data?.datasets ?? chart.data?.datasets;
}

function bindChartSlots(chart: ChartLike): SlotBinding[] {
  const existing = chartBindings.get(chart);
  if (existing) return existing;
  const bindings: SlotBinding[] = [];
  // Store symbolic paths rather than object references: Chart.js 4 `Config.update()` deep-clones
  // `config._config.options.scales` into fresh objects on every `chart.update()`, which would
  // orphan any cached reference to a scale's `ticks`/`grid`/`title` sub-object.
  const rawOptions = getChartRawOptions(chart);
  const tooltip = rawOptions?.plugins?.tooltip;
  if (tooltip) {
    const tooltipKeys: readonly [string, 'text' | 'tipBg' | 'tipBorder'][] = [
      ['backgroundColor', 'tipBg'],
      ['borderColor', 'tipBorder'],
      ['titleColor', 'text'],
      ['bodyColor', 'text'],
    ];
    for (const [key, hint] of tooltipKeys) {
      const slot = classifyLegacyChartColor(tooltip[key], hint);
      if (slot) bindings.push({ kind: 'tooltip', key, slot });
    }
  }

  const legendLabels = rawOptions?.plugins?.legend?.labels;
  if (legendLabels) {
    const slot = classifyLegacyChartColor(legendLabels['color'], 'text');
    if (slot) bindings.push({ kind: 'legend', key: 'color', slot });
  }

  const scales = rawOptions?.scales;
  if (scales) {
    const scaleSections: readonly [ScaleSection, 'text' | 'grid'][] = [
      ['grid', 'grid'],
      ['border', 'grid'],
      ['ticks', 'text'],
      ['title', 'text'],
    ];
    for (const [scaleId, scale] of Object.entries(scales)) {
      if (!scale) continue;
      for (const [section, hint] of scaleSections) {
        const target = scale[section];
        if (!target) continue;
        const slot = classifyLegacyChartColor(target['color'], hint);
        if (slot) bindings.push({ kind: 'scale', scaleId, section, key: 'color', slot });
      }
    }
  }

  const datasets = getChartRawDatasets(chart);
  if (Array.isArray(datasets)) {
    datasets.forEach((ds, index) => {
      const slot = classifyLegacyChartColor(ds?.['borderColor'], 'datasetBorder');
      if (slot) bindings.push({ kind: 'dataset', index, key: 'borderColor', slot });
    });
  }

  chartBindings.set(chart, bindings);
  return bindings;
}

function applyChartBindings(chart: ChartLike, pal: CmsChartPalette): void {
  const bindings = bindChartSlots(chart);
  const rawOptions = getChartRawOptions(chart);
  const datasets = getChartRawDatasets(chart);
  for (const b of bindings) {
    const color = pal[b.slot];
    switch (b.kind) {
      case 'tooltip': {
        const tooltip = rawOptions?.plugins?.tooltip;
        if (tooltip) tooltip[b.key] = color;
        break;
      }
      case 'legend': {
        const labels = rawOptions?.plugins?.legend?.labels;
        if (labels) labels[b.key] = color;
        break;
      }
      case 'scale': {
        const section = rawOptions?.scales?.[b.scaleId]?.[b.section];
        if (section) section[b.key] = color;
        break;
      }
      case 'dataset': {
        const ds = datasets?.[b.index];
        if (ds) ds[b.key] = color;
        break;
      }
    }
  }
  chart.config?.clearCache?.();
}

function wrapChartContextFillText(ctx: CanvasRenderingContext2D, doc: Document): void {
  if (wrappedChartContexts.has(ctx)) return;
  wrappedChartContexts.add(ctx);
  const origFillText = ctx.fillText.bind(ctx);
  ctx.fillText = (text: string, x: number, y: number, maxWidth?: number) => {
    const cur = normalizeColor(ctx.fillStyle);
    if (cur === '#e8edf2' || cur === '#8899aa') {
      const pal = readCmsChartPalette(doc);
      ctx.fillStyle = cur === '#e8edf2' ? pal.text : pal.sub;
    }
    if (maxWidth !== undefined) origFillText(text, x, y, maxWidth);
    else origFillText(text, x, y);
  };
}

function getWindowChart(doc: Document): ChartConstructorLike | null {
  const win = doc.defaultView as (Window & { Chart?: unknown }) | null;
  const chart = win?.Chart;
  if (!chart || (typeof chart !== 'function' && typeof chart !== 'object')) return null;
  return chart as ChartConstructorLike;
}

function syncChartDefaults(chartCtor: ChartConstructorLike, pal: CmsChartPalette): void {
  const defaults = chartCtor.defaults;
  if (!defaults) return;
  const curColor = normalizeColor(defaults.color);
  if (!curColor || curColor === '#8899aa' || curColor === '#666' || curColor === lastAppliedDefaultSub) {
    defaults.color = pal.sub;
    lastAppliedDefaultSub = normalizeColor(pal.sub);
  }
  const curBorder = normalizeColor(defaults.borderColor);
  if (!curBorder || curBorder === '#243a56' || curBorder === 'rgba(0,0,0,0.1)' || curBorder === lastAppliedDefaultGrid) {
    defaults.borderColor = pal.grid;
    lastAppliedDefaultGrid = normalizeColor(pal.grid);
  }
  if (defaults.font) {
    defaults.font.family = pal.fontFamily;
  }
}

function isCanvasInActiveHost(canvas: HTMLCanvasElement | undefined): boolean {
  if (!canvas) return false;
  for (const host of activeRichHosts) {
    if (host.contains(canvas)) return true;
  }
  return false;
}

function ensureChartThemePlugin(chartCtor: ChartConstructorLike, doc: Document): void {
  if (chartCtor.registry?.plugins?.get?.('acCmsTheme')) return;
  chartCtor.register?.({
    id: 'acCmsTheme',
    beforeInit(chart: ChartLike): void {
      if (!isCanvasInActiveHost(chart.canvas)) return;
      const pal = readCmsChartPalette(doc);
      syncChartDefaults(chartCtor, pal);
      applyChartBindings(chart, pal);
      if (chart.ctx) {
        wrapChartContextFillText(chart.ctx, doc);
      }
    },
  });
}

/**
 * Registers the global Chart.js CMS theme plugin for an `<ac-rich-content>` host,
 * updates charts live when `<html data-theme>` toggles, and destroys host charts on cleanup.
 */
export class RichChartThemeAdapter {
  private host: HTMLElement | null = null;
  private doc: Document | null = null;
  private observer: MutationObserver | null = null;

  activate(host: HTMLElement, doc: Document): void {
    this.host = host;
    this.doc = doc;
    activeRichHosts.add(host);
    this.attachChartPlugin();
    if (!this.observer && typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => this.refreshHostCharts());
      this.observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }
  }

  attachChartPlugin(): void {
    if (!this.doc) return;
    const chartCtor = getWindowChart(this.doc);
    if (!chartCtor) return;
    ensureChartThemePlugin(chartCtor, this.doc);
    syncChartDefaults(chartCtor, readCmsChartPalette(this.doc));
  }

  refreshHostCharts(): void {
    if (!this.host || !this.doc) return;
    const chartCtor = getWindowChart(this.doc);
    if (!chartCtor) return;
    const pal = readCmsChartPalette(this.doc);
    syncChartDefaults(chartCtor, pal);
    const instances = chartCtor.instances;
    if (!instances) return;
    for (const chart of Object.values(instances)) {
      if (!chart || !chart.canvas || !this.host.contains(chart.canvas)) continue;
      applyChartBindings(chart, pal);
      if (chart.ctx) {
        wrapChartContextFillText(chart.ctx, this.doc);
      }
      try {
        chart.update?.('none');
      } catch {
        // Ignore charts on detached/hidden canvases.
      }
    }
  }

  cleanup(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.host && this.doc) {
      const chartCtor = getWindowChart(this.doc);
      const instances = chartCtor?.instances;
      if (instances) {
        for (const chart of Object.values(instances)) {
          if (chart?.canvas && this.host.contains(chart.canvas)) {
            try {
              chart.destroy?.();
            } catch {
              // Ignore destroy errors on detached canvases.
            }
          }
        }
      }
      activeRichHosts.delete(this.host);
    }
    this.host = null;
    this.doc = null;
  }
}

const TABBAR_SCROLL_GUARD_MS = 160;

/**
 * Prevents sticky CMS tabbars (`[class$="-tabbar"]`) from jumping downward into the footer
 * when a tab is clicked near the top of the page, while smoothly scrolling back to top when
 * switching tabs after scrolling past the tabbar.
 */
export class StickyTabbarScrollGuard {
  private restoreFn: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  handleCaptureClick(event: MouseEvent, host: HTMLElement, doc: Document): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest('button');
    if (!btn || !host.contains(btn)) return;
    const tabbar = btn.closest<HTMLElement>('[class$="-tabbar"]');
    if (!tabbar || !host.contains(tabbar)) return;

    const win = doc.defaultView;
    if (!win || typeof win.getComputedStyle !== 'function') return;
    if (win.getComputedStyle(tabbar).position !== 'sticky') return;

    const headerH = parseFloat(win.getComputedStyle(doc.documentElement).getPropertyValue('--ac-header-height')) || 60;
    const wasStuck = tabbar.getBoundingClientRect().top <= headerH + 2;

    this.activateGuard(win, wasStuck);
  }

  private activateGuard(win: Window, scrollToTop: boolean): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (!this.restoreFn) {
      const hadOwnScrollTo = Object.prototype.hasOwnProperty.call(win, 'scrollTo');
      const origScrollTo = win.scrollTo;
      const elProto = (win as Window & { Element?: typeof Element }).Element?.prototype ?? Element.prototype;
      const origScrollIntoView = elProto.scrollIntoView;

      win.scrollTo = (() => undefined) as typeof win.scrollTo;
      elProto.scrollIntoView = (() => undefined) as typeof elProto.scrollIntoView;

      this.restoreFn = () => {
        if (hadOwnScrollTo) {
          win.scrollTo = origScrollTo;
        } else {
          delete (win as { scrollTo?: unknown }).scrollTo;
        }
        elProto.scrollIntoView = origScrollIntoView;
      };

      if (scrollToTop) {
        queueMicrotask(() => {
          if (!this.restoreFn) return;
          try {
            (origScrollTo as (options: ScrollToOptions) => void).call(win, { top: 0, behavior: 'smooth' });
          } catch {
            // Ignore environments without ScrollToOptions support.
          }
        });
      }
    } else if (scrollToTop) {
      // Already guarded within the 160ms window; defer native scroll until restored.
      this.cleanup();
      this.activateGuard(win, true);
      return;
    }

    this.timer = setTimeout(() => this.cleanup(), TABBAR_SCROLL_GUARD_MS);
  }

  cleanup(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.restoreFn?.();
    this.restoreFn = null;
  }
}
