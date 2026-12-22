import { HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { map } from 'rxjs';

function setOfReference(reference: string): string {
  const m = /^(?:ALT|FAN)_([^_]+)_/.exec(reference);
  return m ? m[1] : '';
}

interface CardLike {
  reference?: string;
  cardReference?: string;
  set?: { reference?: string } | string | null;
}

function withFilledSet(item: unknown): { value: unknown; changed: boolean } {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return { value: item, changed: false };
  const card = item as CardLike;
  const ref = typeof card.reference === 'string' ? card.reference : typeof card.cardReference === 'string' ? card.cardReference : null;
  const existingSet = card.set && typeof card.set === 'object' ? card.set : null;
  if (!existingSet?.reference && ref) {
    const setRef = (typeof card.set === 'string' && card.set.trim()) || setOfReference(ref);
    if (setRef) {
      return {
        value: { ...card, set: { ...(existingSet ?? {}), reference: setRef } },
        changed: true,
      };
    }
  }
  return { value: item, changed: false };
}

function patchList(items: unknown[]): { value: unknown[]; changed: boolean } {
  let changed = false;
  const next = items.map((item) => {
    const res = withFilledSet(item);
    if (res.changed) changed = true;
    return res.value;
  });
  return changed ? { value: next, changed: true } : { value: items, changed: false };
}

/**
 * Replaces the legacy global fetch patch in `includes/footer.php`: ensures `card.set.reference`
 * is always populated from `card.reference` / `card.cardReference` (`ALT_<SET>_...`) on Cards API
 * responses without mutating response objects in place.
 */
export const cardsSetFallbackInterceptor: HttpInterceptorFn = (req, next) => {
  if (!/\/api\/cards\b/.test(req.url)) return next(req);
  return next(req).pipe(
    map((event) => {
      if (!(event instanceof HttpResponse) || !event.body || typeof event.body !== 'object') {
        return event;
      }
      const body = event.body as { member?: unknown[] } | unknown[];
      if (Array.isArray(body)) {
        const res = patchList(body);
        return res.changed ? event.clone({ body: res.value }) : event;
      }
      if (Array.isArray(body.member)) {
        const res = patchList(body.member);
        return res.changed ? event.clone({ body: { ...body, member: res.value } }) : event;
      }
      const res = withFilledSet(body);
      return res.changed ? event.clone({ body: res.value }) : event;
    }),
  );
};
