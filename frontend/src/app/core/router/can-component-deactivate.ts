import type { RouterStateSnapshot, UrlTree } from '@angular/router';
import type { Observable } from 'rxjs';

/** A page that may hold back the navigation leaving it (unsaved changes). */
export interface CanComponentDeactivate {
  canDeactivate?(
    nextState?: RouterStateSnapshot,
  ): boolean | UrlTree | Observable<boolean | UrlTree> | Promise<boolean | UrlTree>;
}
