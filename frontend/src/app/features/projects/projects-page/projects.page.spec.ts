import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { SiteApiService, type SiteProjectsPayload } from '../../../core/site-api/site-api.service';
import { ProjectsPage } from './projects.page';

describe('ProjectsPage', () => {
  it('hides the redundant media link from the accessibility tree when imageUrl is null', async () => {
    const payload: SiteProjectsPayload = {
      categories: [{ id: 1, slug: 'tools', name: 'Outils' }],
      activeCat: '',
      projects: [
        {
          id: 10,
          title: 'Deck Helper',
          description: 'Useful helper',
          url: 'https://helper.example',
          imageUrl: null,
          submittedBy: 'Alice',
          categoryName: 'Outils',
          categorySlug: 'tools',
        },
        {
          id: 11,
          title: 'Card Viewer',
          description: 'With screenshot',
          url: 'https://viewer.example',
          imageUrl: 'https://cdn.example/shot.webp',
          submittedBy: 'Bob',
          categoryName: 'Outils',
          categorySlug: 'tools',
        },
      ],
    };

    const queryParams$ = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      imports: [ProjectsPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
        { provide: SiteApiService, useValue: { getProjects: () => Promise.resolve(payload) } },
      ],
    });

    const fixture = TestBed.createComponent(ProjectsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const mediaLinks = [...el.querySelectorAll<HTMLAnchorElement>('.project-media > a')];
    expect(mediaLinks).toHaveLength(2);
    for (const link of mediaLinks) {
      expect(link.getAttribute('tabindex')).toBe('-1');
      expect(link.getAttribute('aria-hidden')).toBe('true');
    }

    const titleLinks = [...el.querySelectorAll<HTMLAnchorElement>('.news-card-title a')];
    expect(titleLinks.map((a) => a.textContent?.trim())).toEqual(['Deck Helper', 'Card Viewer']);
    for (const link of titleLinks) {
      expect(link.getAttribute('aria-hidden')).toBeNull();
    }
  });

  it('omits anchor tags when project url is empty instead of emitting href=""', async () => {
    const payload: SiteProjectsPayload = {
      categories: [],
      activeCat: '',
      projects: [
        {
          id: 12,
          title: 'Offline Tool',
          description: 'No public URL',
          url: '',
          imageUrl: null,
          submittedBy: 'Carol',
          categoryName: '',
          categorySlug: '',
        },
      ],
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      imports: [ProjectsPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
        { provide: SiteApiService, useValue: { getProjects: () => Promise.resolve(payload) } },
      ],
    });
    const fixture = TestBed.createComponent(ProjectsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('article a[href]')).toHaveLength(0);
    expect(el.querySelector('.news-card-title')?.textContent?.trim()).toBe('Offline Tool');
  });
});
