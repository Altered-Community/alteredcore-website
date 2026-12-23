import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type UrlTree } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { adminRoutes } from './admin.routes';

describe('adminRoutes', () => {
  it('mounts AdminShellComponent with adminAuthGuard and all section routes', () => {
    const root = adminRoutes[0];
    expect(root.canActivate?.length).toBe(1);
    const children = root.children ?? [];
    const paths = children.map((c) => c.path);

    expect(paths).toContain('');
    expect(paths).toContain('news');
    expect(paths).toContain('pages');
    expect(paths).toContain('media');
    expect(paths).toContain('projects');
    expect(paths).toContain('users');
    expect(paths).toContain('groups');
    expect(paths).toContain('features');
    expect(paths).toContain('features/cards/json');
    expect(paths).toContain('features/events');
    expect(paths).toContain('features/tournaments/:id/ranking');
    expect(paths).toContain('features/deck-vote');
    expect(paths).toContain('cardref');
  });

  it('redirects legacy /admin/feature?section=... URLs to native Angular routes', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const router = TestBed.inject(Router);
    const legacy = adminRoutes[0].children?.find((r) => r.path === 'feature');
    expect(typeof legacy?.redirectTo).toBe('function');

    const redirect = legacy!.redirectTo as (info: { queryParams: Record<string, string> }) => UrlTree;

    const cardrefTree = TestBed.runInInjectionContext(() =>
      redirect({ queryParams: { section: 'cardref-cards', family: 'FAM_1', q: 'axiom' } }),
    );
    expect(router.serializeUrl(cardrefTree)).toBe('/admin/cardref/cards?family=FAM_1&q=axiom');

    const rankingTree = TestBed.runInInjectionContext(() =>
      redirect({ queryParams: { section: 'tournament-ranking', tournament: '42' } }),
    );
    expect(router.serializeUrl(rankingTree)).toBe('/admin/features/tournaments/42/ranking');

    const eventsTree = TestBed.runInInjectionContext(() => redirect({ queryParams: { section: 'events-settings' } }));
    expect(router.serializeUrl(eventsTree)).toBe('/admin/features/events');

    const unknownTree = TestBed.runInInjectionContext(() => redirect({ queryParams: { section: 'unknown' } }));
    expect(router.serializeUrl(unknownTree)).toBe('/admin');
  });

  it('attaches canDeactivate guards to edit and settings routes', () => {
    const children = adminRoutes[0].children ?? [];
    for (const path of [
      'news/new',
      'news/:id/edit',
      'pages/:id/edit',
      'homepage',
      'privacy',
      'footer',
      'settings',
      'users/:id/edit',
      'groups/:id/edit',
      'features/cards/json',
      'features/events',
    ]) {
      const route = children.find((r) => r.path === path);
      expect(route?.canDeactivate?.length, `expected canDeactivate on ${path}`).toBeGreaterThan(0);
    }
  });
});
