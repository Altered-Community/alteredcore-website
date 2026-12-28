import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  SiteBootstrapService,
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { OwnershipPage } from './ownership.page';

describe('OwnershipPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: { ownership: '/api/v1/services/ownership' },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    TestBed.configureTestingModule({
      imports: [OwnershipPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('reacts immediately when auth state flips to signed out and wires boosterCount to subnav', async () => {
    const fixture = TestBed.createComponent(OwnershipPage);
    fixture.detectChanges();

    const req = http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr');
    req.flush([
      { boosterTypeKey: 'unique-random-core', name: 'Core Unique', quantity: 2, imagePath: null },
      { boosterTypeKey: 'unique-random-alize', name: 'Alize Unique', quantity: 1, imagePath: null },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.own-hub-grid')).not.toBeNull();
    expect(el.querySelector('app-ownership-subnav .ac-count')?.textContent?.trim()).toBe('3');

    // Flip auth state to signed out: template must react without stale summary snapshot
    TestBed.inject(SiteBootstrapService).setAuthState(null);
    fixture.detectChanges();

    expect(el.querySelector('.own-hub-grid')).toBeNull();
    expect(el.querySelector('button[acbutton]')).not.toBeNull();
    expect(el.querySelector('app-ownership-subnav .ac-count')).toBeNull();
  });

  it('uses FeatureAccess.canUse("ownership", "ownership") so disabled feature or missing service shows unavailable notice', () => {
    TestBed.resetTestingModule();
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: { ownership: '' },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    TestBed.configureTestingModule({
      imports: [OwnershipPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(OwnershipPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-notice--warning')).not.toBeNull();
    expect(el.querySelector('.own-hub-grid')).toBeNull();
  });
});
