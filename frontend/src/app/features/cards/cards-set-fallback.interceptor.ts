import { HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { map } from 'rxjs';
import { setOfReference } from '../shared/domain/card-art';

interface CardLike {
  reference?: string;
  set?: { reference?: string } | null;
}

function fillMissingSet(item: unknown): void {
  if (!item || typeof item !== 'object') return;
  const card = item as CardLike;
  if ((!card.set || !card.set.reference) && typeof card.reference === 'string') {
    const setRef = setOfReference(card.reference);
    if (setRef) {
      card.set = { ...(card.set ?? {}), reference: setRef };
    }
  }
}

/**
 * Replaces the legacy global fetch patch in `includes/footer.php`: ensures `card.set.reference`
 * is always populated from `card.reference` (`ALT_<SET>_...`) on Cards API responses.
 */
export const cardsSetFallbackInterceptor: HttpInterceptorFn = (req, next) => {
  if (!/\/api\/cards\b/.test(req.url)) return next(req);
  return next(req).pipe(
    map((event) => {
      if (!(event instanceof HttpResponse) || !event.body || typeof event.body !== 'object') {
        return event;
      }
      const body = event.body as { member?: unknown[] } | unknown[];
      const list = Array.isArray(body) ? body : Array.isArray(body.member) ? body.member : [body];
      list.forEach(fillMissingSet);
      return event;
    }),
  );
};
