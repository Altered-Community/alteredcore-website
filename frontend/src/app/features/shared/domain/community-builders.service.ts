import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { HostService } from '../../../core/host/host.service';
import { uiLocale } from '../../../core/i18n/locale-state';

/** A community deckbuilder of the site (admin › Community builders). */
export interface CommunityBuilder {
  title: string;
  description: string;
  image: string | null;
  url: string;
}

/**
 * The site's community deckbuilders (endpoint `community-builders`); empty on an error, or without the site.
 */
@Service()
export class CommunityBuildersService {
  private readonly http = inject(HttpClient);
  private readonly host = inject(HostService);

  list(): Observable<CommunityBuilder[]> {
    if (!this.host.siteApi()) return of([]);
    return this.http.get<CommunityBuilder[]>(this.host.siteUrl('/api/rebuilder/community-builders'), { params: { locale: uiLocale() } }).pipe(
      map((list) => (Array.isArray(list) ? list : [])),
      catchError(() => of([])),
    );
  }
}
