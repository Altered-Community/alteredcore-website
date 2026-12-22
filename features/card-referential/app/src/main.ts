import { setUiLocale } from './app/core/i18n';
import { readHost } from './app/embed/host';

const host = readHost();

setUiLocale(host.lang)
  .then(() => import('./app/embed/bootstrap'))
  .then((m) => m.bootstrapEmbedded(host))
  .catch((err) => console.error('Card referential admin failed to start', err));
