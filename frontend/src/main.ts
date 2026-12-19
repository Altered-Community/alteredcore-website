import { setAssetBase } from './app/core/asset-url';
import { initRuntimeBootstrap } from './app/core/bootstrap/site-bootstrap.service';
import { prefetchInitialRoute } from './app/core/http/prefetch';
import { setSiteLocale, setUiLocale } from './app/core/i18n/locale.service';

function renderStartupFallback(uiLang: 'en' | 'fr'): void {
  const root = document.querySelector('ac-root');
  if (!root || root.childElementCount > 0) return;
  const page = document.createElement('div');
  page.className = 'ac-page';
  const box = document.createElement('div');
  box.className = 'ac-notice ac-notice--danger';
  box.setAttribute('role', 'alert');
  const msg = document.createElement('span');
  msg.textContent =
    uiLang === 'fr'
      ? 'L’application n’a pas pu démarrer. Rechargez la page pour réessayer.'
      : 'The application failed to start. Reload the page to try again.';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ac-button ac-button--sm ac-button--secondary';
  btn.textContent = uiLang === 'fr' ? 'Recharger' : 'Reload';
  btn.addEventListener('click', () => location.reload());
  box.append(msg, btn);
  page.appendChild(box);
  root.appendChild(page);
}

const payload = initRuntimeBootstrap();
const base = payload.baseUrl.replace(/\/+$/, '');
setAssetBase(`${base}/frontend/dist/browser/`);
setSiteLocale(payload.lang);
try {
  prefetchInitialRoute(payload, location.pathname, location.search);
} catch {
  // Best-effort startup prefetch must never block SPA bootstrap.
}

setUiLocale(payload.uiLang)
  .then(async () => {
    const [{ bootstrapApplication }, { App }, { appConfig }] = await Promise.all([
      import('@angular/platform-browser'),
      import('./app/app'),
      import('./app/app.config'),
    ]);
    await bootstrapApplication(App, appConfig);
  })
  .catch((err) => {
    console.error('AlteredCore application failed to start', err);
    renderStartupFallback(payload.uiLang === 'en' ? 'en' : 'fr');
  });
