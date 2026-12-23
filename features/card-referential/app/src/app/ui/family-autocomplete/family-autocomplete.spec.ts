import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService } from '../../core/admin-nav.service';
import { CardApiService } from '../../core/card-api.service';
import { ReferentialStore } from '../../core/referential.store';
import { FamilyAutocomplete } from './family-autocomplete';

describe('FamilyAutocomplete', () => {
  let searchFamilies: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    searchFamilies = vi.fn().mockResolvedValue({
      total: 2,
      page: 1,
      pageSize: 20,
      items: [
        { id: 1, cardTypeReference: 'CHARACTER', name: { fr_FR: 'Lyra' }, flavorText: {}, subTypes: [] },
        { id: 2, cardTypeReference: 'SPELL', name: { fr_FR: 'Lyrisme' }, flavorText: {}, subTypes: [] },
      ],
    });
    TestBed.configureTestingModule({
      imports: [FamilyAutocomplete],
      providers: [
        { provide: CardApiService, useValue: { searchFamilies } },
        {
          provide: ReferentialStore,
          useValue: { uiLang: () => 'fr', cardTypeName: (r: string) => r },
        },
        {
          provide: AdminNavService,
          useValue: {
            phpSectionUrl: () => '/admin/feature?section=cardref-cards',
            openFamilyFromLink: () => undefined,
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tracks aria-selected, ignores Enter without activeIndex, handles Escape, and surfaces errors', async () => {
    const fixture = TestBed.createComponent(FamilyAutocomplete);
    const picked: unknown[] = [];
    fixture.componentInstance.picked.subscribe((x) => picked.push(x));
    fixture.detectChanges();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    expect(input.getAttribute('aria-controls')).toBeNull();

    input.value = 'ly';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(250);
    fixture.detectChanges();

    expect(searchFamilies).toHaveBeenCalledWith({ q: 'ly', pageSize: 20 }, expect.any(AbortSignal));
    expect(input.getAttribute('aria-controls')).toBe('cr-family-search-list');

    // Enter with activeIndex === -1 must NOT pick index 0
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(picked.length).toBe(0);

    // ArrowDown activates option 0 and sets aria-selected="true"
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();
    const opts = fixture.nativeElement.querySelectorAll('[role="option"]');
    expect(opts[0].getAttribute('aria-selected')).toBe('true');
    expect(opts[1].getAttribute('aria-selected')).toBe('false');

    // Escape prevents default and closes
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    input.dispatchEvent(esc);
    fixture.detectChanges();
    expect(esc.defaultPrevented).toBe(true);
    expect(input.getAttribute('aria-controls')).toBeNull();

    // Error state is rendered inline instead of swallowed
    searchFamilies.mockRejectedValueOnce(new Error('network down'));
    input.value = 'lyra';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(250);
    fixture.detectChanges();
    const alert = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('network down');
  });
});
