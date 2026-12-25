import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { AuthSession } from '../../../core/host/auth-session';
import { AuthService } from '../../../core/auth/auth.service';
import { OwnershipCollectionPage } from './ownership-collection.page';

describe('OwnershipCollectionPage', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe(): void {
        /* noop */
      }
      unobserve(): void {
        /* noop */
      }
      disconnect(): void {
        /* noop */
      }
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    resetRuntimeConfigForTests();
  });

  function setup(query: Record<string, string>, ownershipUrl = '/api/v1/services/ownership') {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: { ownership: ownershipUrl },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    const paramMap = convertToParamMap(query);
    TestBed.configureTestingModule({
      imports: [OwnershipCollectionPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthSession, useExisting: AuthService },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: paramMap }, queryParamMap: of(paramMap) },
        },
      ],
    });
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(OwnershipCollectionPage);
    fixture.detectChanges();
    return { fixture, navSpy };
  }

  it('coerces source=owned, clears legacy tab param, and hides source tabs in <app-card-search>', () => {
    const { fixture, navSpy } = setup({ source: 'all', tab: 'ownership' });
    expect(navSpy).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: { source: 'owned', tab: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
    const el = fixture.nativeElement as HTMLElement;
    const search = el.querySelector('app-card-search');
    expect(search).not.toBeNull();
    expect(search?.querySelector('ac-tabs')).toBeNull();
  });

  it('does not navigate when source=owned and no legacy tab param is present', () => {
    const { navSpy } = setup({ source: 'owned' });
    expect(navSpy).not.toHaveBeenCalled();
  });

  it('uses FeatureAccess.canUse("ownership", "ownership") when ownership service is unavailable', () => {
    const { fixture } = setup({ source: 'owned' }, '');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-notice--warning')).not.toBeNull();
    expect(el.querySelector('app-card-search')).toBeNull();
  });
});
