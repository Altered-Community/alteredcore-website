import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RichChartThemeAdapter,
  StickyTabbarScrollGuard,
  adaptLegacyDarkCmsHtml,
  isLegacyDarkCmsStyle,
  readCmsChartPalette,
} from './rich-theme';

describe('rich-theme generic CMS adapter', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    delete (window as Window & { Chart?: unknown }).Chart;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('detects and remaps legacy dark-only CMS stylesheets across sdc, fc, nuc, and sdu patterns', () => {
    const raw =
      '<style>' +
      ':root { --nuc-bg1: #0D1B2A; --nuc-bg2: #162030; --nuc-bg3: #1A2840; --nuc-border: #243A56; --nuc-text: #E8EDF2; --nuc-sub: #8899AA; --nuc-gold: #C9A84C; --nuc-teal-l: #2DD4BF; }' +
      '.nuc-tabbar { background: rgba(13,27,42,0.97); }' +
      '.nuc-tab:hover { background: rgba(255,255,255,.05); }' +
      '.sdu-badge.t1 { background: var(--sdu-accent); color: #0D1B2A; }' +
      '.sdc-badge-pts { color: #5B9AEF; } .sdc-badge-top5 { color: #E8C97A; }' +
      '</style>' +
      '<button class="sdc-tab active" style="--fc:#C9A84C">Aperçu</button>' +
      '<script>var KEEP = "--fc:#C9A84C";</script>';

    const res = adaptLegacyDarkCmsHtml(raw);
    expect(res.adapted).toBe(true);
    expect(res.html).toContain('--nuc-bg1: var(--ac-cms-bg1)');
    expect(res.html).toContain('--nuc-bg2: var(--ac-cms-bg2)');
    expect(res.html).toContain('--nuc-bg3: var(--ac-cms-bg3)');
    expect(res.html).toContain('--nuc-border: var(--ac-cms-border)');
    expect(res.html).toContain('--nuc-text: var(--ac-cms-text)');
    expect(res.html).toContain('--nuc-sub: var(--ac-cms-sub)');
    expect(res.html).toContain('--nuc-gold: var(--ac-cms-gold)');
    expect(res.html).toContain('--nuc-teal-l: var(--ac-cms-teal-text)');
    expect(res.html).toContain('background: var(--ac-cms-tabbar-bg)');
    expect(res.html).toContain('background: var(--ac-cms-hover)');
    expect(res.html).toContain('color: var(--ac-cms-on-gold)');
    expect(res.html).toContain('color: var(--ac-cms-blue-text)');
    expect(res.html).toContain('color: var(--ac-cms-gold-text)');
    expect(res.html).toContain('style="--fc:var(--ac-cms-gold)"');
    // Script bodies must never be rewritten
    expect(res.html).toContain('var KEEP = "--fc:#C9A84C";');
  });

  it('leaves regular light CMS styles and already dual-themed stylesheets untouched', () => {
    const faqHtml = '<style>.faq-intro { color: var(--neutral-500); } .faq-item { border-radius: .9rem; }</style><p>FAQ</p>';
    expect(adaptLegacyDarkCmsHtml(faqHtml)).toEqual({ html: faqHtml, adapted: false });

    const dualCss = ':root { --x: #ffffff; } :root[data-theme="dark"] { --x: #162030; --y: #243A56; }';
    expect(isLegacyDarkCmsStyle(dualCss)).toBe(false);
  });

  it('strips inline pure-black text and hardcoded Google Docs link blues while preserving intentional colors and scripts', () => {
    const raw =
      '<p><span style="font-size: 11pt; color: #000000; font-weight: bold;">Constructed</span>' +
      '<span style="color: rgb(0, 0, 0);"> and </span>' +
      '<a style="text-decoration: none;" href="/pages/bans"><span style="font-size: 11pt; color: #1155cc; background-color: transparent;">Balance Updates</span></a>' +
      '<a href="/pages/doc"><span style="color: rgb(17, 85, 204);">Doc</span></a>' +
      '<span style="color: black; background-color: #000000;">badge</span>' +
      '<span style="color: #c9a84c;">Gold</span></p>' +
      '<script>var x = "style=\\"color: #000000; color: #1155cc;\\"";</script>';

    const res = adaptLegacyDarkCmsHtml(raw);
    expect(res.adapted).toBe(false);
    expect(res.html).toContain('style="font-size: 11pt; font-weight: bold;"');
    expect(res.html).not.toContain('color: #000000; font-weight');
    expect(res.html).not.toContain('color: rgb(0, 0, 0)');
    expect(res.html).not.toContain('color: #1155cc; background-color');
    expect(res.html).not.toContain('color: rgb(17, 85, 204)');
    expect(res.html).toContain('style="font-size: 11pt; background-color: transparent;">Balance Updates');
    expect(res.html).toContain('style="background-color: #000000;"');
    expect(res.html).toContain('style="color: #c9a84c;"');
    expect(res.html).toContain('var x = "style=\\"color: #000000; color: #1155cc;\\"";');
  });

  it('adapts Chart.js options, pie borders, custom fillText datalabels, and live theme toggles', async () => {
    const registeredPlugins: { id: string; beforeInit?: (c: unknown) => void }[] = [];
    const instances: Record<string, unknown> = {};
    const destroySpy = vi.fn();
    const updateSpy = vi.fn();

    const fakeChartCtor = {
      defaults: { color: '#8899AA', borderColor: '#243A56', font: { family: 'sans-serif' } },
      instances,
      registry: {
        plugins: {
          get: (id: string) => registeredPlugins.find((p) => p.id === id),
        },
      },
      register: (p: { id: string; beforeInit?: (c: unknown) => void }) => {
        registeredPlugins.push(p);
      },
    };
    (window as Window & { Chart?: unknown }).Chart = fakeChartCtor;

    const host = document.createElement('div');
    const canvas = document.createElement('canvas');
    host.appendChild(canvas);
    document.body.appendChild(host);

    const drawnColors: string[] = [];
    const fakeCtx = {
      fillStyle: '#E8EDF2',
      fillText(this: { fillStyle: string }) {
        drawnColors.push(String(this.fillStyle));
      },
    } as unknown as CanvasRenderingContext2D;

    const clearCacheSpy = vi.fn();
    const rawOptions = {
      plugins: {
        tooltip: { backgroundColor: '#1A2840', borderColor: '#243A56', titleColor: '#E8EDF2', bodyColor: '#8899AA' },
        legend: { labels: { color: '#E8EDF2' } },
      },
      scales: {
        x: {
          grid: { color: '#243A56' },
          border: { color: '#243A56' },
          ticks: { color: '#8899AA' },
          title: { color: '#8899AA' },
        },
        y: { grid: { display: false }, border: { color: '#243A56' }, ticks: { color: '#E8EDF2' } },
      },
    };
    const rawDatasets = [{ backgroundColor: '#E59139', borderColor: '#0D1B2A' }];
    // Simulate Chart.js 4 Config.update() cloning `options.scales` into fresh objects on every update().
    const cloneScales = () => {
      rawOptions.scales = structuredClone(rawOptions.scales);
    };
    const fakeChart = {
      canvas,
      ctx: fakeCtx,
      config: { _config: { options: rawOptions, data: { datasets: rawDatasets } }, clearCache: clearCacheSpy },
      options: rawOptions,
      data: { datasets: rawDatasets },
      update: (mode?: string) => {
        updateSpy(mode);
        cloneScales();
      },
      destroy: destroySpy,
    };
    instances['0'] = fakeChart;

    const adapter = new RichChartThemeAdapter();
    try {
      adapter.activate(host, document);
      const plugin = registeredPlugins.find((p) => p.id === 'acCmsTheme');
      expect(plugin).toBeDefined();

      // Light mode beforeInit followed by Chart.js initial update() cloning `scales`
      plugin!.beforeInit!(fakeChart);
      fakeChart.update();
      updateSpy.mockClear();

      const lightPal = readCmsChartPalette(document);
      expect(fakeChart.options.plugins.tooltip.backgroundColor).toBe(lightPal.tipBg);
      expect(fakeChart.options.plugins.tooltip.titleColor).toBe(lightPal.text);
      expect(fakeChart.options.plugins.legend.labels.color).toBe(lightPal.text);
      expect(fakeChart.options.scales.x.grid.color).toBe(lightPal.grid);
      expect(fakeChart.options.scales.x.border.color).toBe(lightPal.grid);
      expect(fakeChart.options.scales.y.ticks.color).toBe(lightPal.text);
      expect(fakeChart.data.datasets[0].backgroundColor).toBe('#E59139');
      expect(fakeChart.data.datasets[0].borderColor).toBe(lightPal.bgCard);

      // Custom dlPlugin drawing #E8EDF2 (outside bar) vs rgba(255,255,255,0.82) (inside bar)
      fakeCtx.fillStyle = '#E8EDF2';
      fakeCtx.fillText('189', 100, 20);
      fakeCtx.fillStyle = 'rgba(255,255,255,0.82)';
      fakeCtx.fillText('VaderMIB', 50, 20);
      expect(drawnColors).toEqual([lightPal.text, 'rgba(255,255,255,0.82)']);

      // Live toggle to dark mode via data-theme attribute (after scales were cloned)
      document.documentElement.setAttribute('data-theme', 'dark');
      await new Promise((r) => setTimeout(r, 0));
      const darkPal = readCmsChartPalette(document);
      expect(updateSpy).toHaveBeenCalledWith('none');
      expect(clearCacheSpy).toHaveBeenCalled();
      expect(fakeChart.options.plugins.tooltip.titleColor).toBe(darkPal.text);
      expect(fakeChart.options.scales.y.ticks.color).toBe(darkPal.text);
      expect(fakeChart.options.scales.x.ticks.color).toBe(darkPal.sub);
      expect(fakeChart.options.scales.x.grid.color).toBe(darkPal.grid);
      expect(fakeChart.options.scales.x.border.color).toBe(darkPal.grid);

      fakeCtx.fillStyle = '#E8EDF2';
      fakeCtx.fillText('189', 100, 20);
      expect(drawnColors[2]).toBe(darkPal.text);

      // Live toggle back to light mode (after another scales clone inside update('none'))
      document.documentElement.removeAttribute('data-theme');
      await new Promise((r) => setTimeout(r, 0));
      expect(fakeChart.options.scales.y.ticks.color).toBe(lightPal.text);
      expect(fakeChart.options.scales.x.ticks.color).toBe(lightPal.sub);
    } finally {
      adapter.cleanup();
      host.remove();
    }
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('suppresses downward scroll on un-stuck sticky tabbar clicks and scrolls to top when stuck', async () => {
    vi.useFakeTimers();
    const scrollToSpy = vi.fn();
    const scrollIntoViewSpy = vi.fn();
    const origScrollTo = window.scrollTo;
    const origScrollIntoView = Element.prototype.scrollIntoView;
    window.scrollTo = scrollToSpy;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    const host = document.createElement('div');
    const tabbar = document.createElement('div');
    tabbar.className = 'sdc-tabbar';
    tabbar.style.position = 'sticky';
    const tabBtn = document.createElement('button');
    tabBtn.textContent = 'Axiom';
    tabbar.appendChild(tabBtn);
    const winnerLink = document.createElement('button');
    winnerLink.className = 'sdc-winner-card';
    host.appendChild(tabbar);
    host.appendChild(winnerLink);
    document.body.appendChild(host);

    const guard = new StickyTabbarScrollGuard();
    try {
      // Case 1: tabbar not stuck (top = 150 > 62) -> suppress inline script scrollIntoView/scrollTo
      vi.spyOn(tabbar, 'getBoundingClientRect').mockReturnValue({ top: 150 } as DOMRect);
      guard.handleCaptureClick(new MouseEvent('click', { bubbles: true }), host, document);
      // Dispatch directly with target = tabBtn
      const ev1 = new MouseEvent('click');
      Object.defineProperty(ev1, 'target', { value: tabBtn });
      guard.handleCaptureClick(ev1, host, document);

      tabbar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.scrollTo({ top: 238, behavior: 'smooth' });
      expect(scrollIntoViewSpy).not.toHaveBeenCalled();
      expect(scrollToSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(200);
      // Native methods restored after guard window
      window.scrollTo({ top: 10 });
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 10 });
      scrollToSpy.mockClear();

      // Case 2: tabbar IS stuck (top = 60 <= 62) -> smoothly scroll back to top: 0
      vi.spyOn(tabbar, 'getBoundingClientRect').mockReturnValue({ top: 60 } as DOMRect);
      const ev2 = new MouseEvent('click');
      Object.defineProperty(ev2, 'target', { value: tabBtn });
      guard.handleCaptureClick(ev2, host, document);
      await Promise.resolve();
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
      scrollToSpy.mockClear();
      vi.advanceTimersByTime(200);

      // Case 3: click outside tabbar (winner card) -> never suppressed
      const ev3 = new MouseEvent('click');
      Object.defineProperty(ev3, 'target', { value: winnerLink });
      guard.handleCaptureClick(ev3, host, document);
      window.scrollTo({ top: 450, behavior: 'smooth' });
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 450, behavior: 'smooth' });
    } finally {
      guard.cleanup();
      host.remove();
      window.scrollTo = origScrollTo;
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });
});
