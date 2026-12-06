import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { SiteApiService, type SitePagePayload } from '../../../core/site-api/site-api.service';
import { IframePage } from './iframe.page';

describe('IframePage', () => {
  it('renders external iframe, bar link, and hides loader on iframe load', async () => {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ nav: '5' }));
    const setTitle = vi.fn();
    const payload: SitePagePayload = {
      type: 'iframe',
      navId: 5,
      title: 'Tournament Bracket',
      iframeUrl: 'https://bracket.example/view',
      isFullwidth: true,
    };

    TestBed.configureTestingModule({
      imports: [IframePage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
        { provide: SiteApiService, useValue: { getPage: () => Promise.resolve(payload) } },
        { provide: PageTitle, useValue: { set: setTitle } },
      ],
    });

    const fixture = TestBed.createComponent(IframePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.iframe-shell')).not.toBeNull();
    expect(el.querySelector('.iframe-shell--contained')).toBeNull();
    expect(el.querySelector<HTMLAnchorElement>('.iframe-bar__link')?.getAttribute('href')).toBe('https://bracket.example/view');
    expect(el.querySelector('.iframe-loader')).not.toBeNull();
    expect(setTitle).toHaveBeenCalledWith('Tournament Bracket');

    const frame = el.querySelector<HTMLIFrameElement>('.iframe-wrap iframe')!;
    expect(frame).toBeTruthy();
    const sandbox = frame.getAttribute('sandbox') ?? '';
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-same-origin');
    expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    frame.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(el.querySelector('.iframe-loader')).toBeNull();
  });

  it('rejects non-HTTPS external URLs and URLs with credentials without setting pageTitle to res.title (NCP-002)', async () => {
    for (const badUrl of ['http://insecure.example/view', 'https://user:pass@bracket.example/view', 'https://user@bracket.example/view']) {
      TestBed.resetTestingModule();
      const setTitle = vi.fn();
      const queryParamMap$ = new BehaviorSubject(convertToParamMap({ nav: '7' }));
      const payload: SitePagePayload = {
        type: 'iframe',
        navId: 7,
        title: 'Secret Title',
        iframeUrl: badUrl,
        isFullwidth: false,
      };
      TestBed.configureTestingModule({
        imports: [IframePage],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
          { provide: SiteApiService, useValue: { getPage: () => Promise.resolve(payload) } },
          { provide: PageTitle, useValue: { set: setTitle } },
        ],
      });
      const fixture = TestBed.createComponent(IframePage);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('iframe')).toBeNull();
      expect(el.querySelector('#iframe-bar')).toBeNull();
      expect(setTitle).not.toHaveBeenCalledWith('Secret Title');
      expect(setTitle).toHaveBeenCalledWith('Page introuvable');
    }
  });

  it('allows http://localhost and http://127.0.0.1 embeds for local dev (NCP-002)', async () => {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ nav: '8' }));
    const payload: SitePagePayload = {
      type: 'iframe',
      navId: 8,
      title: 'Local Dev Tool',
      iframeUrl: 'http://127.0.0.1:4999/embed',
      isFullwidth: false,
    };
    TestBed.configureTestingModule({
      imports: [IframePage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
        { provide: SiteApiService, useValue: { getPage: () => Promise.resolve(payload) } },
        { provide: PageTitle, useValue: { set: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(IframePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('iframe')).not.toBeNull();
  });

  it('hides iframe bar and iframe when iframeUrl uses a disallowed scheme', async () => {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ nav: '6' }));
    const payload: SitePagePayload = {
      type: 'iframe',
      navId: 6,
      title: 'Unsafe',
      iframeUrl: 'javascript:alert(1)',
      isFullwidth: false,
    };

    TestBed.configureTestingModule({
      imports: [IframePage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
        { provide: SiteApiService, useValue: { getPage: () => Promise.resolve(payload) } },
        { provide: PageTitle, useValue: { set: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(IframePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#iframe-bar')).toBeNull();
    expect(el.querySelector('iframe')).toBeNull();
    expect(el.textContent).not.toContain('javascript:');
  });
});
