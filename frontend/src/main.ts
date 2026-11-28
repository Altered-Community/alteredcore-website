import { setAssetBase } from './app/core/asset-url';
import { readBootstrapPayload } from './app/core/bootstrap/site-bootstrap.service';
import { prefetchInitialRoute } from './app/core/http/prefetch';
import { setContentLocale, setUiLocale } from './app/core/i18n/locale.service';
import { environment } from './environments/environment';

const payload = readBootstrapPayload();
const env = environment as { -readonly [K in keyof typeof environment]: (typeof environment)[K] };
env.cardsApiUrl = payload.services.cards || env.cardsApiUrl;
env.uniquesApiUrl = payload.services.uniques || env.uniquesApiUrl;
env.uniquesFrontierFormat = payload.uniquesFrontierFormat || env.uniquesFrontierFormat;
env.decksApiUrl = payload.services.decks || env.decksApiUrl;
env.cdnUrl = payload.services.cdn || env.cdnUrl;
env.ownershipApiUrl = payload.services.ownership || env.ownershipApiUrl;
env.siteUrl = payload.baseUrl ?? env.siteUrl;
env.siteCsrf = payload.csrf ?? env.siteCsrf;
env.apiUrl = `${payload.baseUrl.replace(/\/+$/, '')}/api/rebuilder/`;

const base = payload.baseUrl.replace(/\/+$/, '');
setAssetBase(`${base}/frontend/dist/browser/`);
setContentLocale(payload.lang);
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
