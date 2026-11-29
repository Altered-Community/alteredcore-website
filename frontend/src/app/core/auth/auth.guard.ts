import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { AuthService } from './auth.service';

/**
 * Protects routes that require a signed-in account.
 * For Keycloak, triggers the external OIDC login redirect; for local auth, redirects to `/pages/login?redirect=...`.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) return true;
  const bootstrap = inject(SiteBootstrapService);
  if (bootstrap.auth().provider === 'keycloak') {
    auth.login(state.url);
    return false;
  }
  return inject(Router).createUrlTree(['/pages/login'], { queryParams: { redirect: state.url } });
};
