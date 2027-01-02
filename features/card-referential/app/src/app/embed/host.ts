import { InjectionToken } from '@angular/core';

export interface AlteredCoreHost {
  readonly version: number;
  readonly baseUrl: string;
  readonly siteName: string;
  readonly lang: 'en' | 'fr';
  readonly theme: 'light' | 'dark';
  readonly csrf: string;
  readonly services: { cards?: string; cdn?: string; communityCdn?: string; uniques?: string };
  readonly page: {
    plugin: string;
    slug: string;
    basePath: string;
    subPath: string;
    assetsUrl: string;
    apiUrl: string;
    mount: 'shadow' | 'light';
    css?: string[];
  };
  fetch(url: string, init?: RequestInit): Promise<Response>;
  setTitle(title: string): void;
  getMount(pluginId: string): AlteredCoreMount;
  showError?(pluginId: string, message?: string): void;
}

export interface AlteredCoreMount {
  host: HTMLElement;
  root: ShadowRoot | HTMLElement;
  container: HTMLElement;
  showError?(message?: string): void;
}

export const SUPPORTED_HOST_VERSION = 1;
export const PLUGIN_ID = 'card-referential';

export const ALTERED_CORE = new InjectionToken<AlteredCoreHost>('ALTERED_CORE');
export const EMBED_MOUNT = new InjectionToken<AlteredCoreMount>('EMBED_MOUNT');

export function readHost(): AlteredCoreHost {
  const host = (globalThis as { AlteredCore?: AlteredCoreHost }).AlteredCore;
  if (!host) throw new Error('card-referential: window.AlteredCore is missing.');
  if (host.version !== SUPPORTED_HOST_VERSION) {
    throw new Error(`card-referential: host contract v${host.version} is not supported (expected v${SUPPORTED_HOST_VERSION}).`);
  }
  return host;
}
