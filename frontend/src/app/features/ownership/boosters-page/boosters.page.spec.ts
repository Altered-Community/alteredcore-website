import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  SiteBootstrapService,
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { BoostersPage } from './boosters.page';

describe('BoostersPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: {
        ownership: '/api/v1/services/ownership',
        cdn: 'https://cdn.alteredcore.org',
        cards: 'https://cards.alteredcore.org',
        uniques: 'https://search.altered.re',
      },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    TestBed.configureTestingModule({
      imports: [BoostersPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: CardCatalogService,
          useValue: {
            uniqueFaces: () => of(new Map()),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('normalizes cardReference, renders <ac-unique-card> for Unique pulls and <img> for non-Uniques in the staging overlay', async () => {
    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();

    http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr').flush([
      { boosterTypeKey: 'unique-random-axiom', name: 'Axiom Unique', quantity: 2, imagePath: '/img/boosters/unique-random-axiom.webp' },
      { boosterTypeKey: 'alt-art-random-eolecb', name: 'Alt Art', quantity: 1, imagePath: '/img/boosters/alt-art-random-eolecb.webp' },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Subnav badge shows total booster count (3)
    expect(el.querySelector('app-ownership-subnav .ac-count')?.textContent?.trim()).toBe('3');

    // Click first booster to open the interactive staging overlay
    const openTrigger = el.querySelector<HTMLButtonElement>('.boosters-item button[acbutton]');
    expect(openTrigger).not.toBeNull();
    openTrigger!.click();
    fixture.detectChanges();

    const dialog = el.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();

    // Trigger open inside the staging overlay
    const stageOpenBtn = dialog!.querySelector<HTMLButtonElement>('.boosters-stage__open');
    expect(stageOpenBtn).not.toBeNull();
    stageOpenBtn!.click();
    fixture.detectChanges();

    // Spinner is shown while POST /open runs
    expect(dialog!.querySelector('.ac-spinner')).not.toBeNull();

    const openReq = http.expectOne(
      (r) => r.url === '/api/v1/services/ownership/api/boosters/unique-random-axiom/open' && r.method === 'POST',
    );
    openReq.flush([{ cardReference: 'ALT_CORE_B_AX_106_U_530', name: 'Kelon Unique', rarity: 'UNIQUE' }]);
    await fixture.whenStable();
    fixture.detectChanges();

    // Unique card renders via <ac-unique-card>, NEVER via broken CDN <img>
    expect(dialog!.querySelector('ac-unique-card')).not.toBeNull();
    const brokenCdnImgs = Array.from(dialog!.querySelectorAll<HTMLImageElement>('img')).filter((img) =>
      img.src.includes('ALT_CORE_B_AX_106_U_530.webp'),
    );
    expect(brokenCdnImgs).toEqual([]);

    // Navigate to next booster with ArrowRight and open a non-Unique card
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();

    const nextOpenBtn = el.querySelector<HTMLButtonElement>('[role="dialog"] .boosters-stage__open');
    expect(nextOpenBtn).not.toBeNull();
    nextOpenBtn!.click();
    fixture.detectChanges();

    const openReq2 = http.expectOne(
      (r) => r.url === '/api/v1/services/ownership/api/boosters/alt-art-random-eolecb/open' && r.method === 'POST',
    );
    openReq2.flush([{ cardReference: 'ALT_CORE_B_AX_09_C', name: 'Fée Clochette', rarity: 'COMMON' }]);
    await fixture.whenStable();
    fixture.detectChanges();

    const stageDialog = el.querySelector('[role="dialog"]')!;
    expect(stageDialog.querySelector('ac-unique-card')).toBeNull();
    const cardImg = stageDialog.querySelector<HTMLImageElement>('.boosters-stage__card img');
    expect(cardImg?.src).toContain('/cards/fr/CORE/ALT_CORE_B_AX_09_C.webp');

    // Escape closes the overlay
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('surfaces upstream 409 error verbatim and refreshes booster inventory', async () => {
    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();

    http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr').flush([
      { boosterTypeKey: 'unique-random-core', name: 'Core Unique', quantity: 1, imagePath: null },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.boosters-item button[acbutton]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[role="dialog"] .boosters-stage__open')!.click();
    fixture.detectChanges();

    const openReq = http.expectOne(
      (r) => r.url === '/api/v1/services/ownership/api/boosters/unique-random-core/open' && r.method === 'POST',
    );
    openReq.flush('Not enough boosters remaining in inventory.', { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    fixture.detectChanges();

    // Inventory refresh is triggered on 409
    const refreshReq = http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr');
    refreshReq.flush([]);
    await fixture.whenStable();
    fixture.detectChanges();

    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Not enough boosters remaining in inventory.');
  });

  it('shows a clear session-expired banner with Sign-in button on 401', async () => {
    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();

    http
      .expectOne('/api/v1/services/ownership/api/boosters?locale=fr')
      .flush({ error: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.querySelector('button[acbutton]')).not.toBeNull();
  });

  it('surfaces upstream 404 JSON error message verbatim', async () => {
    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();

    http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr').flush([
      { boosterTypeKey: 'unknown-booster', name: 'Unknown', quantity: 1, imagePath: null },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.boosters-item button[acbutton]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[role="dialog"] .boosters-stage__open')!.click();
    fixture.detectChanges();

    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/boosters/unknown-booster/open' && r.method === 'POST')
      .flush({ error: 'Unknown booster type key.' }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Unknown booster type key.');
  });

  it('uses FeatureAccess.canUse("ownership", "ownership") to guard unavailable service', () => {
    TestBed.resetTestingModule();
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: { ownership: '' },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    TestBed.configureTestingModule({
      imports: [BoostersPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-notice--warning')).not.toBeNull();
  });

  it('locks body scroll while stage is open, restores on destroy, and clears subnav badge on sign-out', async () => {
    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();

    http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr').flush([
      { boosterTypeKey: 'unique-random-core', name: 'Core Unique', quantity: 2, imagePath: null },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-ownership-subnav .ac-count')?.textContent?.trim()).toBe('2');

    el.querySelector<HTMLButtonElement>('.boosters-item button[acbutton]')!.click();
    fixture.detectChanges();
    expect(document.body.style.overflow).toBe('hidden');

    TestBed.inject(SiteBootstrapService).setAuthState(null);
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.querySelector('app-ownership-subnav .ac-count')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });

  it('does not issue an orphan GET /api/boosters when destroyed during a 409 POST /open (NPF-013)', async () => {
    const fixture = TestBed.createComponent(BoostersPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr').flush([
      { boosterTypeKey: 'core', name: 'Core', quantity: 1, imagePath: null },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.boosters-item button[acbutton]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[role="dialog"] .boosters-stage__open')!.click();
    fixture.detectChanges();

    const openReq = http.expectOne(
      (r) => r.url === '/api/v1/services/ownership/api/boosters/core/open' && r.method === 'POST',
    );
    fixture.destroy();
    openReq.flush('conflict', { status: 409, statusText: 'Conflict' });
    await Promise.resolve();
    await Promise.resolve();
    http.expectNone('/api/v1/services/ownership/api/boosters?locale=fr');
  });
});
