import { HttpErrorResponse } from '@angular/common/http';

/** Extracts a user-facing error message from an `HttpErrorResponse` or error-shaped JSON body, falling back to `fallback`. */
export function extractApiError(err: unknown, fallback: string): string {
  const body = err instanceof HttpErrorResponse ? err.error : (err as { error?: unknown } | null)?.error;
  if (typeof body === 'string' && body.trim()) return body.trim();
  if (body && typeof body === 'object' && 'error' in body) {
    const msg = (body as { error?: unknown }).error;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}
