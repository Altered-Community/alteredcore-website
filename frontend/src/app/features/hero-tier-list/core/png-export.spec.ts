import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import type { Hero } from './heroes';
import { ART_LOAD_TIMEOUT_MS, MAX_CANVAS_AREA, exportFileName, renderTierListPng } from './png-export';

const HERO: Hero = {
  id: 'AX-001',
  name: 'Sierra & Oddball Long Name',
  faction: 'AX',
  reference: 'ALT_CORE_B_AX_01_C',
  set: 'CORE',
};

function createFakeContext() {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    scale: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  };
}

describe('png-export', () => {
  let originalImage: typeof window.Image;

  beforeEach(() => {
    originalImage = window.Image;
    setRuntimeConfigForTests({
      services: { cdn: 'https://cdn.example', cardApi: 'https://cards.example' },
    });
  });

  afterEach(() => {
    window.Image = originalImage;
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
  });

  it('normalizes diacritics, punctuation, length, and empty fallbacks in exportFileName', () => {
    expect(exportFileName('Été 2026 — Tier list des héros !')).toBe('ete-2026-tier-list-des-heros.png');
    expect(exportFileName('   ---   ')).toBe('tier-list.png');
    expect(exportFileName('')).toBe('tier-list.png');
    const longName = exportFileName('a'.repeat(80));
    expect(longName).toBe(`${'a'.repeat(60)}.png`);
  });

  it('renders rows and falls through to the next CDN source when the first image reports 0x0 size', async () => {
    const tried: string[] = [];
    class FallbackImage {
      crossOrigin = '';
      decoding = '';
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(url: string) {
        tried.push(url);
        if (tried.length === 1) {
          // 0x0 loaded image must be rejected (WNO-039)
          this.naturalWidth = 0;
          this.naturalHeight = 0;
          queueMicrotask(() => this.onload?.());
        } else {
          this.naturalWidth = 744;
          this.naturalHeight = 1039;
          queueMicrotask(() => this.onload?.());
        }
      }
    }
    window.Image = FallbackImage as unknown as typeof window.Image;

    const fakeCtx = createFakeContext();
    const expectedBlob = new Blob(['png-bytes'], { type: 'image/png' });
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => fakeCtx,
          toBlob: (cb: BlobCallback) => cb(expectedBlob),
        } as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    }) as typeof document.createElement);

    const themeEl = origCreate('div');
    themeEl.style.setProperty('--ac-color-bg-app', 'white');
    themeEl.style.setProperty('--ac-tier-red', 'red');
    themeEl.style.setProperty('--ac-faction-axiom', 'brown');

    const blob = await renderTierListPng({
      title: 'Mon classement',
      subtitle: '1 héros classé',
      credit: 'Altered Fan Content',
      rows: [
        { tier: { id: 's', name: 'S', color: 'red', heroes: [HERO.id] }, heroes: [HERO] },
        { tier: { id: 'long', name: 'Très long nom de tier', color: 'blue', heroes: [] }, heroes: [] },
      ],
      themeSource: themeEl,
    });

    expect(blob).toBe(expectedBlob);
    expect(tried).toHaveLength(2);
    expect(tried[0]).toContain('/illustrations/CORE/ALT_CORE_B_AX_01_C_FRAMELESS_T1.webp');
    expect(tried[1]).toContain('/illustrations_hd/CORE/ALT_CORE_B_AX_01_C_FRAMELESS_T1.jpg');
    expect(fakeCtx.drawImage).toHaveBeenCalledTimes(1);
    expect(fakeCtx.fillText).toHaveBeenCalledWith('Mon classement', 40, 76, 1520);
    expect(fakeCtx.scale).toHaveBeenCalledWith(2, 2);
  });

  it('rejects cleanly when canvas 2D context is unavailable or toBlob yields null', async () => {
    const origCreate = document.createElement.bind(document);
    let mode: 'no-ctx' | 'null-blob' = 'no-ctx';
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => (mode === 'no-ctx' ? null : createFakeContext()),
          toBlob: (cb: BlobCallback) => cb(null),
        } as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    }) as typeof document.createElement);

    const input = {
      title: 'T',
      subtitle: '',
      credit: '',
      rows: [],
      themeSource: document.documentElement,
    };
    await expect(renderTierListPng(input)).rejects.toThrow('canvas 2D unavailable');

    mode = 'null-blob';
    await expect(renderTierListPng(input)).rejects.toThrow('PNG unavailable');
  });

  it('caps canvas area <= MAX_CANVAS_AREA on tall tier lists, releases canvas memory in finally, and times out stalled images (NPF-009)', async () => {
    vi.useFakeTimers();
    try {
      class HangingImage {
        crossOrigin = '';
        decoding = '';
        naturalWidth = 0;
        naturalHeight = 0;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src = '';
      }
      window.Image = HangingImage as unknown as typeof window.Image;

      const fakeCtx = createFakeContext();
      let peakArea = 0;
      const canvasStub = {
        _w: 0,
        _h: 0,
        get width() {
          return this._w;
        },
        set width(v: number) {
          this._w = v;
          peakArea = Math.max(peakArea, this._w * this._h);
        },
        get height() {
          return this._h;
        },
        set height(v: number) {
          this._h = v;
          peakArea = Math.max(peakArea, this._w * this._h);
        },
        getContext: () => fakeCtx,
        toBlob: (cb: BlobCallback) => cb(new Blob(['ok'], { type: 'image/png' })),
      };
      const origCreate = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
        tag === 'canvas' ? (canvasStub as unknown as HTMLCanvasElement) : origCreate(tag)) as typeof document.createElement);

      const rows = Array.from({ length: 16 }, (_, i) => ({
        tier: { id: `t${i}`, name: `T${i}`, color: 'red' as const, heroes: i === 0 ? [HERO.id] : [] },
        heroes: i === 0 ? [HERO] : [],
      }));

      const promise = renderTierListPng({
        title: 'Tall board',
        subtitle: '',
        credit: '',
        rows,
        themeSource: document.documentElement,
      });
      await vi.advanceTimersByTimeAsync(ART_LOAD_TIMEOUT_MS + 100);
      const blob = await promise;

      expect(blob.size).toBeGreaterThan(0);
      expect(peakArea).toBeGreaterThan(0);
      expect(peakArea).toBeLessThanOrEqual(MAX_CANVAS_AREA);
      expect(canvasStub.width).toBe(0);
      expect(canvasStub.height).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
