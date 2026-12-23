import { describe, expect, it } from 'vitest';
import { CardRefHostComponent } from './cardref-host/cardref-host';
import { cardRefRoutes } from './cardref.routes';

const EXPECTED_SECTIONS = [
  'cards',
  'effects',
  'catalog',
  'lore',
  'rulings',
  'history',
  'releases',
  'index',
  'formats',
  'banlists',
] as const;

describe('cardRefRoutes', () => {
  it('mounts CardRefHostComponent with route-scoped host providers and all 10 lazy section routes', () => {
    expect(cardRefRoutes).toHaveLength(1);
    const root = cardRefRoutes[0];
    expect(root.path).toBe('');
    expect(root.component).toBe(CardRefHostComponent);
    expect(root.providers?.length).toBeGreaterThan(0);

    const children = root.children ?? [];
    const defaultRedirect = children.find((r) => r.path === '');
    expect(defaultRedirect?.redirectTo).toBe('cards');
    expect(defaultRedirect?.pathMatch).toBe('full');

    const sectionRoutes = children.filter((r) => r.path !== '');
    expect(sectionRoutes.map((r) => r.path)).toEqual([...EXPECTED_SECTIONS]);

    for (const route of sectionRoutes) {
      expect(typeof route.loadComponent).toBe('function');
      expect(route.canActivate?.length).toBe(1);
      expect(route.canDeactivate?.length).toBe(1);
      expect(route.runGuardsAndResolvers).toBe('paramsOrQueryParamsChange');
      expect(typeof route.title).toBe('string');
      expect((route.title as string).length).toBeGreaterThan(0);
    }
  });
});
