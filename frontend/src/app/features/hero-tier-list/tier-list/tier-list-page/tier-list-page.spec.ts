import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../../core/bootstrap/site-bootstrap.service';
import type { RawHeroGroup } from '../../core/heroes';
import { TierListStore } from '../../core/tier-list.store';
import { TierListPage } from './tier-list-page';

const RAW_HEROES: RawHeroGroup[] = [
  {
    slug: 'AX-001',
    name: { fr: 'Sierra' },
    faction: { code: 'AX' },
    cards: [{ reference: 'ALT_CORE_B_AX_01_C', variation: 'standard' }],
  },
  {
    slug: 'BR-001',
    name: { fr: 'Kojo' },
    faction: { code: 'BR' },
    cards: [{ reference: 'ALT_CORE_B_BR_01_C', variation: 'standard' }],
  },
];

describe('TierListPage', () => {
  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({
      lang: 'fr',
      uiLang: 'fr',
      services: { cardApi: 'https://cards.example', cdn: 'https://cdn.example' },
    });
  });

  afterEach(() => {
    localStorage.clear();
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  async function setupReady() {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ member: RAW_HEROES }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    TestBed.configureTestingModule({ imports: [TierListPage] });
    const fixture = TestBed.createComponent(TierListPage);
    const store = TestBed.inject(TierListStore);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.progress')).toBeNull();

    await vi.waitFor(() => expect(store.status()).toBe('ready'));
    fixture.detectChanges();
    return { fixture, store, el: fixture.nativeElement as HTMLElement };
  }

  it('renames title, switches size, adds tiers in edit mode, places/shifts/unranks via action bar, and clears on Escape', async () => {
    const { fixture, store, el } = await setupReady();

    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Tier list des héros');
    expect(el.querySelector('.progress')?.textContent).toContain('0 / 2');

    // Rename title
    const titleInput = el.querySelector<HTMLInputElement>('#tier-list-title')!;
    titleInput.value = 'Meta BTG';
    titleInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Meta BTG');

    // Switch tile size
    const sizeBtns = [...el.querySelectorAll<HTMLButtonElement>('.ac-segmented button')];
    sizeBtns[2].click();
    fixture.detectChanges();
    expect(el.querySelector('.page')?.getAttribute('data-size')).toBe('lg');

    // Edit mode + add tier
    const initialTiers = store.rows().length;
    const editBtn = [...el.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((b) =>
      b.textContent?.includes('Modifier les tiers'),
    )!;
    editBtn.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.add-tier')!.click();
    fixture.detectChanges();
    expect(store.rows().length).toBe(initialTiers + 1);
    editBtn.click();
    fixture.detectChanges();

    // Select both heroes into tier S via action bar, then shift & unrank
    store.select('AX-001');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.action-bar .tier-button')!.click();
    fixture.detectChanges();
    store.select('BR-001');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.action-bar .tier-button')!.click();
    fixture.detectChanges();
    expect(store.rows()[0].heroes.map((h) => h.id)).toEqual(['AX-001', 'BR-001']);

    // Shift second hero left
    store.select('BR-001');
    fixture.detectChanges();
    const moveLeft = el.querySelector<HTMLButtonElement>('.action-bar button[aria-label="Avancer d’une place"]')!;
    moveLeft.click();
    fixture.detectChanges();
    expect(store.rows()[0].heroes.map((h) => h.id)).toEqual(['BR-001', 'AX-001']);

    // Escape closes selection
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('.action-bar')).toBeNull();
  });

  it('resets ranked heroes with an undoable toast that restores the previous ranking', async () => {
    const { fixture, store, el } = await setupReady();
    store.select('AX-001');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.action-bar .tier-button')!.click();
    fixture.detectChanges();
    expect(store.rankedCount()).toBe(1);

    const resetBtn = [...el.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((b) =>
      b.textContent?.includes('Tout retirer'),
    )!;
    resetBtn.click();
    fixture.detectChanges();
    expect(store.rankedCount()).toBe(0);
    const undoToastBtn = el.querySelector<HTMLButtonElement>('.ac-toast__action')!;
    expect(undoToastBtn).not.toBeNull();

    undoToastBtn.click();
    fixture.detectChanges();
    expect(store.rankedCount()).toBe(1);
    expect(el.querySelector('.ac-toast')).toBeNull();
  });

  it('exports a PNG on success and displays an error toast when export fails', async () => {
    const { el } = await setupReady();
    const exportBtn = [...el.querySelectorAll<HTMLButtonElement>('.ac-page-header__actions button')].find((b) =>
      b.textContent?.includes('Exporter en PNG'),
    )!;

    const blob = new Blob(['png'], { type: 'image/png' });
    const fakeCtx = {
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
    let failCanvas = false;
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => (failCanvas ? null : fakeCtx),
          toBlob: (cb: BlobCallback) => cb(blob),
        } as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    }) as typeof document.createElement);
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:tier-list');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    exportBtn.click();
    await vi.waitFor(() => expect(el.querySelector('.ac-toast__message')?.textContent).toContain('PNG téléchargée'));
    expect(createUrlSpy).toHaveBeenCalledWith(blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).not.toHaveBeenCalled();

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failCanvas = true;
    exportBtn.click();
    await vi.waitFor(() => expect(el.querySelector('.ac-toast__message')?.textContent).toContain('échoué'));
  });
});
