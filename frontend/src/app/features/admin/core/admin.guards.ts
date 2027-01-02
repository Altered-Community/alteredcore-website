import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService, safeInternalReturnPath } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import type { AdminSectionKey } from './admin-sections';
import { AdminSessionService } from './admin-session.service';

/**
 * Guards `/admin` and all child admin routes.
 * - Redirects unauthenticated visitors to Keycloak login or `/pages/login?redirect=...`.
 * - Verifies admin access via `AdminSessionService.ensureLoaded()` (`/api/v1/admin/session`) so
 *   admins currently previewing a non-admin group can still reach `/admin` to exit preview.
 * - Redirects non-admin authenticated users back to `/`.
 */
export const adminAuthGuard: CanActivateFn = async (_route, state) => {
  const bootstrap = inject(SiteBootstrapService);
  const auth = inject(AuthService);
  const router = inject(Router);
  const adminSession = inject(AdminSessionService);

  if (!auth.isLoggedIn() && !bootstrap.isAdmin()) {
    const safeTarget = safeInternalReturnPath(state.url, bootstrap.baseUrl()) ?? '/admin';
    if (bootstrap.auth().provider === 'keycloak') {
      auth.login(safeTarget);
      return false;
    }
    return router.createUrlTree(['/pages/login'], { queryParams: { redirect: safeTarget } });
  }

  const sess = await adminSession.ensureLoaded();
  if (!sess || (!sess.effective.canAccessAdmin && sess.preview.activeGroupId === null)) {
    return router.createUrlTree(['/']);
  }
  return true;
};

/**
 * Guards an individual admin section route against RBAC section permissions.
 * Falls back to `/admin` with a notice when the effective group lacks access.
 */
export function adminSectionGuard(section: AdminSectionKey): CanActivateFn {
  return async () => {
    const adminSession = inject(AdminSessionService);
    const router = inject(Router);
    const sess = await adminSession.ensureLoaded();
    if (!sess) return router.createUrlTree(['/']);
    if (adminSession.hasSection(section)) return true;
    adminSession.notify(
      $localize`:@@admin.guard.accessDenied:Accès refusé — vous n’avez pas la permission d’accéder à cette section.`,
      'danger',
    );
    return router.createUrlTree(['/admin']);
  };
}
