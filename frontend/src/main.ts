import { setAssetBase } from './app/core/asset-url';
import { initRuntimeBootstrap } from './app/core/bootstrap/site-bootstrap.service';
import { prefetchInitialRoute } from './app/core/http/prefetch';
import { setSiteLocale, setUiLocale } from './app/core/i18n/locale.service';

const payload = initRuntimeBootstrap();
const base = payload.baseUrl.replace(/\/+$/, '');
setAssetBase(`${base}/frontend/dist/browser/`);
setSiteLocale(payload.lang);
prefetchInitialRoute(payload, location.pathname, location.search);

setUiLocale(payload.uiLang)
  .then(async () => {
    const [{ bootstrapApplication }, { App }, { appConfig }] = await Promise.all([
      import('@angular/platform-browser'),
      import('./app/app'),
      import('./app/app.config'),
    ]);
    await bootstrapApplication(App, appConfig);
  })
  .catch((err) => console.error('AlteredCore application failed to start', err));
