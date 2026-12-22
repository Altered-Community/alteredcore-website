import { importProvidersFrom, provideBrowserGlobalErrorListeners, ɵSHARED_STYLES_HOST as SHARED_STYLES_HOST } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { createApplication } from '@angular/platform-browser';
import { AdminShell } from '../features/shell/admin-shell';
import { ALTERED_CORE, EMBED_MOUNT, PLUGIN_ID, type AlteredCoreHost } from './host';
import { ShadowStylesHost } from './shadow-styles.host';

export async function bootstrapEmbedded(host: AlteredCoreHost): Promise<void> {
  const mount = host.getMount(PLUGIN_ID);
  const root = document.createElement('ac-cardref-admin');
  mount.container.appendChild(root);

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
}
