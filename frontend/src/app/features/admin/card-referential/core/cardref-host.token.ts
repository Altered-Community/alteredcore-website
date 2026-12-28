import { InjectionToken } from '@angular/core';

export interface AlteredCoreHost {
  readonly baseUrl: string;
  readonly siteName: string;
  readonly lang: 'en' | 'fr';
  readonly theme: 'light' | 'dark';
  readonly csrf: string;
  readonly services: { cardApi?: string; cdn?: string; communityCdn?: string; uniques?: string };
  readonly page: {
    slug: string;
    basePath: string;
    assetsUrl: string;
    apiUrl: string;
  };
  setTitle(title: string): void;
}

export const ALTERED_CORE = new InjectionToken<AlteredCoreHost>('ALTERED_CORE');
