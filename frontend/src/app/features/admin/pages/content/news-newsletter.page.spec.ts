import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setCurrentUiLocale, uiLocale } from '../../../../core/i18n/locale-state';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminNewsNewsletterResponse } from '../../core/admin.models';
import { AdminSessionService } from '../../core/admin-session.service';
import { AdminNewsNewsletterPage } from './news-newsletter.page';

const MOCK_NEWSLETTER: AdminNewsNewsletterResponse = {
  news: {
    id: 63,
    titleEn: 'Welcome to Altered Test Environment',
    titleFr: 'Bienvenue sur l’environnement de test Altered',
    isPublished: true,
  },
  listmonkEnabled: false,
  canSave: false,
  listmonkUrl: '',
  lists: { fr: 0, en: 0 },
  previews: {
    fr: '<html><body><h1>Aperçu FR</h1></body></html>',
    en: '<html><body><h1>EN Preview</h1></body></html>',
  },
};

describe('AdminNewsNewsletterPage', () => {
  const initialLocale = uiLocale();

  afterEach(() => {
    setCurrentUiLocale(initialLocale);
    TestBed.resetTestingModule();
  });

  async function mount(response: AdminNewsNewsletterResponse = MOCK_NEWSLETTER) {
    const api = {
      getNewsNewsletter: vi.fn().mockResolvedValue(response),
      saveNewsNewsletter: vi.fn(),
    };
    const session = {
      canPublish: vi.fn().mockReturnValue(true),
      notify: vi.fn(),
    };
    const params$ = new BehaviorSubject(convertToParamMap({ id: '63' }));

    TestBed.configureTestingModule({
      imports: [AdminNewsNewsletterPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: ActivatedRoute, useValue: { paramMap: params$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminNewsNewsletterPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('uses English article title and defaults to EN preview when uiLocale is en', async () => {
    setCurrentUiLocale('en');
    const fixture = await mount();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('h1')?.textContent).toContain('Welcome to Altered Test Environment');
    expect(el.querySelector('h1')?.textContent).not.toContain('Bienvenue');

    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.ac-segmented button'));
    const frBtn = buttons.find((b) => b.textContent?.trim() === 'FR')!;
    const enBtn = buttons.find((b) => b.textContent?.trim() === 'EN')!;
    expect(enBtn.getAttribute('aria-pressed')).toBe('true');
    expect(frBtn.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('iframe.newsletter-preview-frame')?.getAttribute('title')).toContain('(EN)');
  });

  it('uses French article title and defaults to FR preview when uiLocale is fr', async () => {
    setCurrentUiLocale('fr');
    const fixture = await mount();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('h1')?.textContent).toContain('Bienvenue sur l’environnement de test Altered');

    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.ac-segmented button'));
    const frBtn = buttons.find((b) => b.textContent?.trim() === 'FR')!;
    const enBtn = buttons.find((b) => b.textContent?.trim() === 'EN')!;
    expect(frBtn.getAttribute('aria-pressed')).toBe('true');
    expect(enBtn.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('iframe.newsletter-preview-frame')?.getAttribute('title')).toContain('(FR)');
  });

  it('falls back to the other language title when the preferred locale title is empty', async () => {
    setCurrentUiLocale('en');
    const fixture = await mount({
      ...MOCK_NEWSLETTER,
      news: { ...MOCK_NEWSLETTER.news, titleEn: '' },
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Bienvenue sur l’environnement de test Altered');
  });
});
