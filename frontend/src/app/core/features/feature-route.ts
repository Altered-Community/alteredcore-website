import { inject } from '@angular/core';
import type { CanMatchFn, Routes } from '@angular/router';
import { FeatureAccess } from './feature-access.service';
import type { FeatureId } from './feature-manifest';

/**
 * Route guard enforcing feature activation (when bound to an owning feature) and per-page visibility.
 */
export function featureRouteGuard(featureId?: FeatureId): CanMatchFn {
  return (_route, segments) => {
    const access = inject(FeatureAccess);
    if (featureId && !access.isActive(featureId)) {
      return false;
    }
    const slug = segments[0]?.path === 'pages' ? (segments[1]?.path ?? '') : '';
    if (!slug) {
      return true;
    }
    return access.isPageVisible(slug);
  };
}

/**
 * Declares a group of routes owned by one Feature Module, structurally binding `canMatch`
 * to every route in the group so a route cannot omit feature enforcement.
 */
export function featureRouteGroup(featureId: FeatureId, routes: Routes): Routes {
  const guard = featureRouteGuard(featureId);
  return routes.map((route) => ({
    ...route,
    canMatch: [guard, ...(route.canMatch ?? [])],
  }));
}
