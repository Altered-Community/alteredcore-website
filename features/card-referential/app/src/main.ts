import { setUiLocale } from './app/core/i18n';
import { PLUGIN_ID, readHost, type AlteredCoreHost } from './app/embed/host';

let host: AlteredCoreHost | null = null;

function showFatalError(err: unknown): void {
  const detail = err instanceof Error ? err.message : String(err);
  console.error('Card referential admin failed to start', err);
  const message =
    host?.lang === 'fr'
      ? `Le référentiel cartes n’a pas pu démarrer : ${detail}`
      : `Card referential admin failed to start: ${detail}`;

  if (host && typeof host.showError === 'function') {
    host.showError(PLUGIN_ID, message);
    return;
  }
  const el = document.querySelector<HTMLElement>(`[data-ac-plugin="${PLUGIN_ID}"]`);
  if (!el) return;
  el.dataset['acError'] = '1';
  el.style.display = '';
  const placeholder = el.querySelector('.ac-spa-placeholder');
  if (placeholder) placeholder.remove();
  const container = el.shadowRoot?.querySelector<HTMLElement>('.ac-plugin-root') ?? el;
  container.style.visibility = '';
  container.textContent = '';
  const alert = document.createElement('div');
  alert.className = 'ac-notice ac-notice--danger';
  alert.setAttribute('role', 'alert');
  alert.textContent = message;
  container.appendChild(alert);
}

try {
  host = readHost();
  const resolvedHost = host;
  setUiLocale(resolvedHost.lang)
    .then(() => import('./app/embed/bootstrap'))
    .then((m) => m.bootstrapEmbedded(resolvedHost))
    .catch((err) => showFatalError(err));
} catch (err) {
  showFatalError(err);
}
