import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { uiLocale } from '../../../core/i18n/locale.service';

/** A community deckbuilder of the site (admin › Community builders). */
export interface CommunityBuilder {
  title: string;
  description: string;
  image: string | null;
  url: string;
}

/**
 * The site's community deckbuilders (endpoint `community-builders`); empty on an error.
 */
@Service()
export class CommunityBuildersService {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  list(): Observable<CommunityBuilder[]> {
    return this.http.get<CommunityBuilder[]>(this.bootstrap.siteUrl('/api/rebuilder/community-builders'), { params: { locale: uiLocale() } }).pipe(
      map((list) => (Array.isArray(list) ? list : [])),
      catchError(() => of([])),
    );
  }
}
