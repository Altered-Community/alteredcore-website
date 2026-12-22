import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, EffectFragmentItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { FragmentPicker, type PickedFragment } from './fragment-picker';

const SAMPLE_ITEMS: EffectFragmentItem[] = [
  {
    idGd: 10,
    type: 'Trigger',
    slot: 'MAIN_EFFECT',
    keywordReference: null,
    text: { en_US: '{J}', fr_FR: '{J}' },
  },
  {
    idGd: 20,
    type: 'Trigger',
    slot: 'ECHO_EFFECT',
    keywordReference: null,
    text: { en_US: '{D} :', fr_FR: '{D} :' },
  },
];

describe('FragmentPicker', () => {
  const searchEffectFragments = vi.fn<CardApiService['searchEffectFragments']>();

  beforeEach(() => {
    searchEffectFragments.mockReset();
    searchEffectFragments.mockResolvedValue({ items: SAMPLE_ITEMS, total: 2, page: 1, pageSize: 30 });

    TestBed.configureTestingModule({
      imports: [FragmentPicker],
      providers: [
        {
          provide: ALTERED_CORE,
          useValue: {
            version: 1,
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'fr',
            theme: 'dark',
            csrf: 'tok',
            services: {},
            page: {
              plugin: 'card-referential',
              slug: 'cardref-cards',
              basePath: '',
              subPath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
              mount: 'shadow',
            },
            fetch: globalThis.fetch,
            setTitle: () => undefined,
            getMount: () => {
              throw new Error('unused');
            },
          },
        },
        { provide: EMBED_MOUNT, useValue: { root: document, host: document.body } },
        { provide: CardApiService, useValue: { searchEffectFragments } },
      ],
    });

    const store = TestBed.inject(ReferentialStore);
    store.context.set({
      configured: true,
      lang: 'fr',
      actor: 'alice',
      actorId: 'u1',
      cdnUrl: '',
      communityCdnUrl: '',
      csrf: 'tok',
      sections: {
        cards: { access: true, canEdit: true, canPublish: true },
        effects: { access: true, canEdit: true },
        catalog: { access: true, canEdit: true },
        lore: { access: true, canEdit: true },
        rulings: { access: true, canEdit: true },
        history: { access: true, canEdit: true },
        releases: { access: true, canEdit: true },
      },
    } as AdminContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('closes immediately on blur without setTimeout and clears pending timer on destroy', async () => {
    const fixture = TestBed.createComponent(FragmentPicker);
    fixture.componentRef.setInput('fragmentType', 'Trigger');
    fixture.componentRef.setInput('label', 'Déclencheur');
    fixture.detectChanges();

    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBeTruthy();

    input.dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-controls')).toBeNull();

    // Debounce timer cancelled on destroy
    searchEffectFragments.mockClear();
    input.dispatchEvent(new FocusEvent('focus'));
    input.value = 'abc';
    input.dispatchEvent(new Event('input'));
    fixture.destroy();
    await new Promise((r) => setTimeout(r, 260));
    // results() was already populated, so refocus didn't re-fetch and the debounced input timer was cancelled on destroy.
    expect(searchEffectFragments).toHaveBeenCalledTimes(0);
  });

  it('resets cached results when slotFilter or fragmentType changes', async () => {
    const fixture = TestBed.createComponent(FragmentPicker);
    fixture.componentRef.setInput('fragmentType', 'Trigger');
    fixture.componentRef.setInput('slotFilter', 'MAIN_EFFECT');
    fixture.detectChanges();

    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(searchEffectFragments).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('slotFilter', 'ECHO_EFFECT');
    fixture.detectChanges();

    input.dispatchEvent(new FocusEvent('focus'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(searchEffectFragments).toHaveBeenCalledTimes(2);
    expect(searchEffectFragments).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'Trigger', slot: 'ECHO_EFFECT' }),
      expect.any(AbortSignal),
    );
  });

  it('surfaces API errors visibly with role="alert"', async () => {
    searchEffectFragments.mockRejectedValueOnce(new Error('HTTP 500 boom'));
    const fixture = TestBed.createComponent(FragmentPicker);
    fixture.componentRef.setInput('fragmentType', 'Output');
    fixture.detectChanges();

    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
      'HTTP 500 boom',
    );
  });

  it('supports keyboard ARIA combobox navigation (ArrowDown/Up, Enter, Escape)', async () => {
    const fixture = TestBed.createComponent(FragmentPicker);
    fixture.componentRef.setInput('fragmentType', 'Trigger');
    fixture.detectChanges();

    const picked: (PickedFragment | null)[] = [];
    fixture.componentInstance.picked.subscribe((val) => picked.push(val));

    const root = fixture.nativeElement as HTMLElement;
    const input = root.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.dispatchEvent(new FocusEvent('focus'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    let options = Array.from(root.querySelectorAll<HTMLElement>('[role="option"]'));
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    expect(options[1].getAttribute('aria-selected')).toBe('false');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    options = Array.from(root.querySelectorAll<HTMLElement>('[role="option"]'));
    expect(options[1].getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1].id);

    // Escape closes without emitting
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(picked).toHaveLength(0);

    // Reopen and pick with ArrowDown + Enter
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(picked).toHaveLength(1);
    expect(picked[0]?.id).toBe(10);
  });
});
