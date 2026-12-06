import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';
import type { Card } from '../metier/card-models';

export type RichCardLoader = (reference: string, lang: string) => Observable<Card>;

/** Unique-card lookup used by `RichCardLightboxOverlay`, provided lazily at the app root to avoid ui → features imports. */
export const RICH_CARD_LOADER = new InjectionToken<RichCardLoader>('RICH_CARD_LOADER');
