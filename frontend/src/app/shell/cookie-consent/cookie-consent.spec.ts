import { DOCUMENT } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { AcCookieConsent } from './cookie-consent';

describe('AcCookieConsent', () => {
  const consentSignal = signal({ needed: true, policyUrl: '/pages/privacy' });
  const dismissSpy = vi.fn(() => consentSignal.set({ needed: false, policyUrl: '/pages/privacy' }));

  beforeEach(() => {
    consentSignal.set({ needed: true, policyUrl: '/pages/privacy' });
    dismissSpy.mockClear();
    TestBed.configureTestingModule({
      imports: [AcCookieConsent],
      providers: [
        provideRouter([]),
        {
          provide: SiteBootstrapService,
          useValue: {
            cookieConsent: consentSignal.asReadonly(),
            dismissCookieConsent: dismissSpy,
          },
        },
      ],
    });
  });

  it('writes consent cookie on DOCUMENT and dismisses banner when accepted', () => {
    const doc = TestBed.inject(DOCUMENT);
    const fixture = TestBed.createComponent(AcCookieConsent);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('button');
    expect(btn).not.toBeNull();
    btn.click();

    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(doc.cookie).toContain('alteredcore_consent=1');
  });
});
