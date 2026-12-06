import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { SiteApiService, type SitePagePayload } from '../../../core/site-api/site-api.service';
import { ContentPage } from './content.page';

describe('ContentPage', () => {
  it('renders <app-not-found-page> and updates PageTitle when the slug is not found', async () => {
    const paramMap$ = new BehaviorSubject(convertToParamMap({ slug: 'missing-page' }));
    const setTitle = vi.fn();

    TestBed.configureTestingModule({
      imports: [ContentPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable(), snapshot: { data: {} } } },
        { provide: SiteApiService, useValue: { getPage: () => Promise.reject(new Error('404')) } },
        { provide: PageTitle, useValue: { set: setTitle } },
      ],
    });

    const fixture = TestBed.createComponent(ContentPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-not-found-page')).not.toBeNull();
    expect(el.querySelector('.not-found-code')?.textContent?.trim()).toBe('404');
    expect(el.querySelector('h1')?.textContent?.trim()).toBeTruthy();
    expect(el.querySelector('a[href="/"]')).not.toBeNull();
    expect(setTitle).toHaveBeenCalledWith('Page introuvable');
  });

  it('renders the page heading, rich content, and sets PageTitle when found', async () => {
    const paramMap$ = new BehaviorSubject(convertToParamMap({ slug: 'privacy' }));
    const setTitle = vi.fn();
    const payload: SitePagePayload = {
      type: 'privacy',
      slug: 'privacy',
      title: 'Politique de confidentialité',
      contentHtml: '<p>Données protégées.</p>',
    };

    TestBed.configureTestingModule({
      imports: [ContentPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable(), snapshot: { data: {} } } },
        { provide: SiteApiService, useValue: { getPage: () => Promise.resolve(payload) } },
        { provide: PageTitle, useValue: { set: setTitle } },
      ],
    });

    const fixture = TestBed.createComponent(ContentPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-not-found-page')).toBeNull();
    expect(el.querySelector('h1.content-title')?.textContent?.trim()).toBe('Politique de confidentialité');
    expect(el.textContent).toContain('Données protégées.');
    expect(setTitle).toHaveBeenCalledWith('Politique de confidentialité');
  });

  it('shows a retryable error banner instead of 404 on HTTP 500', async () => {
    const paramMap$ = new BehaviorSubject(convertToParamMap({ slug: 'rules' }));
    const getPage = vi
      .fn()
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }))
      .mockResolvedValueOnce({ type: 'content', slug: 'rules', title: 'Règles', contentHtml: '<p>OK</p>' });

    TestBed.configureTestingModule({
      imports: [ContentPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable(), snapshot: { data: {} } } },
        { provide: SiteApiService, useValue: { getPage } },
        { provide: PageTitle, useValue: { set: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(ContentPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-not-found-page')).toBeNull();
    const retryBtn = el.querySelector<HTMLButtonElement>('[role="alert"] button');
    expect(retryBtn).not.toBeNull();
    retryBtn!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('h1.content-title')?.textContent?.trim()).toBe('Règles');
  });

  it('disables script execution by default on standard CMS content pages unless explicitly authorized by server (NCP-001)', async () => {
    const paramMap$ = new BehaviorSubject(convertToParamMap({ slug: 'rules' }));
    const payload: SitePagePayload = {
      type: 'content',
      slug: 'rules',
      title: 'Règles',
      contentHtml: '<p>Texte</p><script>window.__ncp001Ran = true;</script>',
    };

    TestBed.configureTestingModule({
      imports: [ContentPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable(), snapshot: { data: {} } } },
        { provide: SiteApiService, useValue: { getPage: () => Promise.resolve(payload) } },
        { provide: PageTitle, useValue: { set: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(ContentPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      allowScripts: (p: SitePagePayload & { allowScripts?: boolean }) => boolean;
    };
    expect(comp.allowScripts(payload)).toBe(false);
    expect(comp.allowScripts({ ...payload, allowScripts: true })).toBe(true);
    expect(comp.allowScripts({ type: 'privacy', slug: 'privacy', title: 'P', contentHtml: '', allowScripts: true })).toBe(false);
    expect((window as unknown as { __ncp001Ran?: boolean }).__ncp001Ran).toBeUndefined();
  });
});
