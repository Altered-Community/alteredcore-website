import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { defaultFilters } from '../../shared/domain/card-filters';
import type { Card } from '../../shared/domain/models';
import { filtersFromParams } from '../../shared/domain/search-url';
import { CardDetailPage } from './card-detail.page';

describe('CardDetailPage search filter links', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  function parseHrefFilters(href: string) {
    const parsed = new URL(href, 'https://altered.test');
    expect(parsed.pathname).toBe('/pages/cards');
    const sp = parsed.searchParams;
    return filtersFromParams(
      defaultFilters('all'),
      (key) => sp.getAll(key),
      (key) => sp.get(key),
    );
  }

  it('emits bracketed query params parsed by search-url for badges and Unique variants CTA', async () => {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({ baseUrl: '' });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);

    const sampleCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      cardSubTypes: [{ reference: 'ELEMENTAL', name: { en: 'Elemental' } }],
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const catalogStub = {
      byReference: () => of(sampleCard),
      groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: CardCatalogService, useValue: catalogStub },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: 'ALT_CORE_B_AX_04_C' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badgeHrefs = Array.from(el.querySelectorAll<HTMLAnchorElement>('.card-detail-badges a')).map(
      (a) => a.getAttribute('href') ?? '',
    );
    expect(badgeHrefs.length).toBe(4);
    expect(parseHrefFilters(badgeHrefs[0]).factions).toEqual(['AX']);
    expect(parseHrefFilters(badgeHrefs[1]).rarities).toEqual(['C']);
    expect(parseHrefFilters(badgeHrefs[2]).types).toEqual(['CHARACTER']);
    expect(parseHrefFilters(badgeHrefs[3]).subtypes).toEqual(['ELEMENTAL']);

    // Switch to Prints tab and verify "Chercher des variantes Uniques" CTA
    (fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } }).activeTab.set('prints');
    fixture.detectChanges();
    const uniquesLink = el.querySelector<HTMLAnchorElement>('a[href*="/pages/cards"]');
    const ctaLink = Array.from(el.querySelectorAll<HTMLAnchorElement>('a')).find((a) =>
      (a.textContent ?? '').includes('Uniques'),
    );
    expect(uniquesLink).toBeTruthy();
    expect(ctaLink).toBeTruthy();
    const uniquesFilters = parseHrefFilters(ctaLink!.getAttribute('href') ?? '');
    expect(uniquesFilters.rarities).toEqual(['UNIQUE']);
    expect(uniquesFilters.q).toBe('Kelon Elemental');
  });
});
