import { importProvidersFrom, provideBrowserGlobalErrorListeners, ɵSHARED_STYLES_HOST as SHARED_STYLES_HOST } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { createApplication } from '@angular/platform-browser';
import { AdminShell } from '../features/shell/admin-shell';
import { ALTERED_CORE, EMBED_MOUNT, PLUGIN_ID, type AlteredCoreHost } from './host';
import { ShadowStylesHost } from './shadow-styles.host';

export function reportBootstrapError(host: AlteredCoreHost | null, err: unknown): void {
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

  try {
    const mount = host?.getMount(PLUGIN_ID);
    if (!mount) return;
    if (typeof mount.showError === 'function') {
      mount.showError(message);
      return;
    }
    mount.container.dataset['acError'] = '1';
    mount.container.style.visibility = '';
    mount.container.textContent = '';
    const alert = document.createElement('div');
    alert.className = 'ac-notice ac-notice--danger';
    alert.setAttribute('role', 'alert');
    const p = document.createElement('p');
    p.textContent = message;
    alert.appendChild(p);
    mount.container.appendChild(alert);
    const placeholder = mount.host.querySelector('.ac-spa-placeholder');
    if (placeholder) placeholder.remove();
    mount.host.style.display = '';
  } catch (fallbackErr) {
    console.error('Card referential fallback UI failed', fallbackErr);
  }
}

export async function bootstrapEmbedded(host: AlteredCoreHost): Promise<void> {
  const mount = host.getMount(PLUGIN_ID);
  const root = document.createElement('ac-cardref-admin');
  mount.container.appendChild(root);

  try {
    const app = await createApplication({
      providers: [
        provideBrowserGlobalErrorListeners(),
        importProvidersFrom(FormsModule),
        { provide: ALTERED_CORE, useValue: host },
        { provide: EMBED_MOUNT, useValue: mount },
        { provide: SHARED_STYLES_HOST, useClass: ShadowStylesHost },
      ],
    });
    app.bootstrap(AdminShell, root);
  } catch (err) {
    root.remove();
    reportBootstrapError(host, err);
    throw err;
  }
}
