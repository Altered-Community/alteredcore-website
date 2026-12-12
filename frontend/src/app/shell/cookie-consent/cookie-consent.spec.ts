import { DOCUMENT } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { AcCookieConsent } from './cookie-consent';

@Component({ template: '' })
class DummyPage {}

describe('AcCookieConsent', () => {
  const consentSignal = signal({ needed: true, message: 'Ce site utilise des cookies nécessaires.' });
  const dismissSpy = vi.fn(() => consentSignal.set({ needed: false, message: 'Ce site utilise des cookies nécessaires.' }));

  beforeEach(() => {
    document.body.style.overflow = '';
    consentSignal.set({ needed: true, message: 'Ce site utilise des cookies nécessaires.' });
    dismissSpy.mockClear();
    TestBed.configureTestingModule({
      imports: [AcCookieConsent],
      providers: [
        provideRouter([
          { path: '', component: DummyPage },
          { path: 'pages/privacy', component: DummyPage },
        ]),
        {
          provide: SiteBootstrapService,
          useValue: {
            cookieConsent: consentSignal.asReadonly(),
            dismissCookieConsent: dismissSpy,
            stripBaseUrl: (u: string) => u,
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
    expect(btn.getAttribute('type')).toBe('button');
    btn.click();

    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(doc.cookie).toContain('alteredcore_consent=1');
  });

  it('hides the blocking modal while reading /pages/privacy and restores it when navigating away', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    const fixture = TestBed.createComponent(AcCookieConsent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cookie-backdrop')).not.toBeNull();

    await router.navigateByUrl('/pages/privacy');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cookie-backdrop')).toBeNull();

    await router.navigateByUrl('/');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cookie-backdrop')).not.toBeNull();
  });
});
