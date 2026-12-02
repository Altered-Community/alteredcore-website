import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { AuthService, safeInternalReturnPath } from './auth.service';

/**
 * Protects routes that require a signed-in account.
 * For Keycloak, triggers the external OIDC login redirect; for local auth, redirects to `/pages/login?redirect=...`.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) return true;
  const bootstrap = inject(SiteBootstrapService);
  const safeTarget = safeInternalReturnPath(state.url, bootstrap.baseUrl()) ?? '/';
  if (bootstrap.auth().provider === 'keycloak') {
    auth.login(safeTarget);
    return false;
  }
  return inject(Router).createUrlTree(['/pages/login'], { queryParams: { redirect: safeTarget } });
};
