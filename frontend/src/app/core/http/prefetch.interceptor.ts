import { HttpErrorResponse, HttpHeaders, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { from, switchMap, throwError } from 'rxjs';
import { takePrefetched } from './prefetch';

export const prefetchInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET' || req.responseType !== 'json') return next(req);
  const answer = takePrefetched(req.urlWithParams);
  if (!answer) return next(req);
  return from(answer).pipe(
    switchMap((got) => {
      if (!got) return next(req);
      const headers = new HttpHeaders(got.headers);
      if (got.status < 200 || got.status >= 300) {
        let error: unknown = got.body;
        try {
          error = got.body === '' ? null : JSON.parse(got.body);
        } catch {
          // Non-JSON error body: preserve raw string matching HttpClient behavior.
        }
        return throwError(
          () =>
            new HttpErrorResponse({
              error,
              headers,
              status: got.status,
              statusText: got.statusText,
              url: got.url || req.urlWithParams,
            }),
        );
      }
      let body: unknown;
      try {
        body = got.body === '' ? null : JSON.parse(got.body);
      } catch {
        return next(req);
      }
      return [
        new HttpResponse({
          body,
          headers,
          status: got.status,
          statusText: got.statusText,
          url: got.url || req.urlWithParams,
        }),
      ];
    }),
  );
};
