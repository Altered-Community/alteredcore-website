import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { defaultFilters, type CardSource, type SearchFilters } from '../../shared/domain/card-filters';
import { PROMO_SETS } from '../../shared/domain/card-vocabulary';
import { FiltersPanel } from './filters-panel';

describe('FiltersPanel (promo editions & builder/browse modes)', () => {
  let http: HttpTestingController;
  // Spec files share one jsdom per worker (Vitest `isolate: false`). Reassigning the captured value
  // in afterEach left an own `scrollIntoView` (undefined in jsdom) on HTMLElement.prototype for every
  // later spec of the worker: it shadowed their Element.prototype mocks. Restore the exact state.
  let ownScrollIntoView: PropertyDescriptor | undefined;

  beforeEach(() => {
    ownScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = () => undefined;
    }
  });

  afterEach(() => {
    if (ownScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', ownScrollIntoView);
    } else {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
    resetRuntimeConfigForTests();
  });

  function setup(initial: SearchFilters, factionFilter = true, source: CardSource = 'all') {
    TestBed.configureTestingModule({
      imports: [FiltersPanel],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FiltersPanel);
    fixture.componentRef.setInput('source', source);
    fixture.componentRef.setInput('value', initial);
    fixture.componentRef.setInput('factionFilter', factionFilter);
    fixture.detectChanges();
    // Flush initial artists request
    http.match((r) => r.url.endsWith('/api/v2/artists')).forEach((r) => r.flush({ artists: [] }));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const done = () => {
      http.match(() => true).forEach((r) => r.flush({}));
      fixture.destroy();
      el.remove();
    };
    return { fixture, el, done };
  }

  it('checks and unchecks promo edition checkboxes live without closing the dropdown, with homogenized combobox UI', () => {
    const { fixture, el, done } = setup({ ...defaultFilters('all'), sets: ['DUSTER'], altArts: 'with' });

    // Promo editions combobox lives inside the Illustrations filter section with no .adv-label wrapper (same UI as Subtype/Artist)
    const promoToggle = el.querySelector<HTMLButtonElement>('button[role=combobox][aria-label="Éditions promo"]');
    expect(promoToggle).not.toBeNull();
    expect(promoToggle!.closest('.adv-field')).toBeNull();
    expect(promoToggle!.closest('ac-filter-section')?.querySelector('.title')?.textContent?.trim()).toBe('Illustrations');

    // Open the dropdown and select the first promo edition
    promoToggle!.click();
    fixture.detectChanges();
    const panel = () => document.querySelector<HTMLElement>('.cdk-overlay-container .panel');
    const opts = () => [...(panel()?.querySelectorAll<HTMLElement>('[role=option]') ?? [])];
    expect(opts().length).toBeGreaterThan(1);
    expect(opts().every((o) => o.getAttribute('aria-selected') === 'false')).toBe(true);

    // Clicking an option immediately updates both filters.promoSets AND the live checkbox state while open
    opts()[0].click();
    fixture.detectChanges();
    expect(panel()).not.toBeNull();
    expect(fixture.componentInstance.value().promoSets).toEqual([PROMO_SETS[0].code]);
    expect(opts()[0].getAttribute('aria-selected')).toBe('true');
    expect(opts()[1].getAttribute('aria-selected')).toBe('false');

    // Clicking a second option checks it immediately too
    opts()[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().promoSets).toEqual([PROMO_SETS[0].code, PROMO_SETS[1].code]);
    expect(opts()[0].getAttribute('aria-selected')).toBe('true');
    expect(opts()[1].getAttribute('aria-selected')).toBe('true');

    // Clicking the first option again unchecks it immediately
    opts()[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().promoSets).toEqual([PROMO_SETS[1].code]);
    expect(opts()[0].getAttribute('aria-selected')).toBe('false');
    expect(opts()[1].getAttribute('aria-selected')).toBe('true');

    done();
  });

  it('matches standard browse vs builder type/faction visibility', () => {
    const browse = setup(defaultFilters('all'), true);
    const browseTypes = [...browse.el.querySelectorAll('[aria-label="Type de carte"] button')].map((b) => b.textContent?.trim());
    expect(browseTypes).toContain('Héros');
    expect(browseTypes).toContain('Jeton et mana');
    expect(browse.el.querySelector('[aria-label="Faction"]')).not.toBeNull();
    browse.done();

    TestBed.resetTestingModule();
    const builder = setup(defaultFilters('all'), false);
    const builderTypes = [...builder.el.querySelectorAll('[aria-label="Type de carte"] button')].map((b) => b.textContent?.trim());
    expect(builderTypes).not.toContain('Héros');
    expect(builderTypes).not.toContain('Jeton et mana');
    expect(builder.el.textContent).toContain('Changer de faction');
    // Alt-art filter is hidden on the builder's « Toutes les cartes » tab (only shown in card browser & digital ownership).
    expect(builder.el.querySelector('[aria-label="Illustrations"]')).toBeNull();
    builder.done();

    TestBed.resetTestingModule();
    const builderOwned = setup(defaultFilters('owned'), false, 'owned');
    expect(builderOwned.el.querySelector('[aria-label="Illustrations"]')).not.toBeNull();
    builderOwned.done();
  });

  it('hides unified effects & Frontier environment section when catalog.supportsUnified is false', () => {
    setRuntimeConfigForTests({ services: { uniques: '' } });
    const legacy = setup(defaultFilters('all'), true, 'all');
    expect(legacy.el.querySelector('.scope-section--unified')).toBeNull();
    legacy.done();

    TestBed.resetTestingModule();
    setRuntimeConfigForTests({ services: { uniques: 'https://search.altered.re' } });
    const unified = setup(defaultFilters('all'), true, 'all');
    expect(unified.el.querySelector('.scope-section--unified')).not.toBeNull();
    unified.done();
  });

  it('toggles Errated status chip and selects Cost Relation on unified search', () => {
    const { fixture, el, done } = setup(defaultFilters('all'), true, 'all');

    const statusBtns = () =>
      [...el.querySelectorAll<HTMLButtonElement>('[aria-label="Statut"] button')];
    expect(statusBtns().map((b) => b.textContent?.trim())).toEqual(['Erratum']);

    statusBtns()[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().isErrated).toBe(true);

    const costRelTrigger = el.querySelector<HTMLButtonElement>('ac-select button[aria-label^="Gestion des coûts"]');
    expect(costRelTrigger).not.toBeNull();
    costRelTrigger!.click();
    fixture.detectChanges();
    const options = [...document.querySelectorAll<HTMLElement>('.cdk-overlay-container [role="option"]')];
    expect(options.map((o) => o.textContent?.trim())).toEqual(['Gestion des coûts', 'Main = Réserve', 'Main > Réserve', 'Réserve > Main']);
    options[2].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().costRelation).toBe('main_gt');

    done();
  });

  it('hides Status on account tabs, keeps Cost Relation on owned/collection, and hides both on favorites (Decision 3A)', () => {
    for (const src of ['owned', 'collection'] as const) {
      TestBed.resetTestingModule();
      const { el, done } = setup(defaultFilters(src), true, src);
      expect(el.querySelector('[aria-label="Statut"]')).toBeNull();
      expect(el.querySelector('ac-select button[aria-label^="Gestion des coûts"]')).not.toBeNull();
      done();
    }
    TestBed.resetTestingModule();
    const { el, done } = setup(defaultFilters('favorites'), true, 'favorites');
    expect(el.querySelector('[aria-label="Statut"]')).toBeNull();
    expect(el.querySelector('ac-select button[aria-label^="Gestion des coûts"]')).toBeNull();
    done();
  });

  it('shows non-blocking format warning when UNIQUE is active in a No-Unique deck format (V-M7)', () => {
    const { fixture, el, done } = setup({ ...defaultFilters('all', 'nuc', false), rarities: ['COMMON', 'UNIQUE'] }, false, 'all');
    fixture.componentRef.setInput('format', 'nuc');
    fixture.detectChanges();
    const warn = el.querySelector('.format-warning');
    expect(warn).not.toBeNull();
    expect(warn!.textContent).toContain('Cartes uniques interdites');
    done();
  });

  it('makes noEffect mutually exclusive with active effects and support (V-M9)', () => {
    const initial: SearchFilters = {
      ...defaultFilters('all'),
      effects: [{ id: 'e1', triggers: [], conditions: [], effects: [{ id: 90, text: 'Piochez' }] }],
      support: { id: 'support', triggers: [], conditions: [], effects: [{ id: 41, text: 'Ravitaillez' }] },
    };
    const { fixture, el, done } = setup(initial, true, 'all');
    const noEffectBtn = [...el.querySelectorAll<HTMLButtonElement>('[aria-label="Recherche avancée"] button')].find(
      (b) => b.textContent?.trim() === 'Sans effet',
    )!;
    noEffectBtn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().noEffect).toBe(true);
    expect(fixture.componentInstance.value().effects).toEqual([]);
    expect(fixture.componentInstance.value().support.effects).toEqual([]);

    // Adding an effect clears noEffect automatically.
    fixture.componentInstance.addEffect();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().noEffect).toBe(false);
    expect(fixture.componentInstance.value().effects).toHaveLength(1);
    done();
  });

  it('prunes orphaned promoSets when unchecking parent sets or clicking Aucune (WND-044)', () => {
    const promo = PROMO_SETS[0];
    const { fixture, el, done } = setup({
      ...defaultFilters('all'),
      sets: [promo.parent, 'CORE'],
      altArts: 'with',
      promoSets: [promo.code],
    });
    fixture.componentInstance.toggleSet(promo.parent, false);
    fixture.detectChanges();
    expect(fixture.componentInstance.value().sets).toEqual(['CORE']);
    expect(fixture.componentInstance.value().promoSets).toEqual([]);

    fixture.componentRef.setInput('value', {
      ...defaultFilters('all'),
      sets: [promo.parent],
      altArts: 'with',
      promoSets: [promo.code],
    });
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('ac-filter-section button.link')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value().sets).toEqual([]);
    expect(fixture.componentInstance.value().promoSets).toEqual([]);
    done();
  });
});
