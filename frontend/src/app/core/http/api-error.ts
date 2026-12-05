import { HttpErrorResponse } from '@angular/common/http';

const MAX_PLAIN_ERROR_LENGTH = 300;

function isSafePlainMessage(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_PLAIN_ERROR_LENGTH && !trimmed.startsWith('<');
}

/** Extracts a user-facing error message from an `HttpErrorResponse` or error-shaped JSON body, falling back to `fallback`. */
export function extractApiError(err: unknown, fallback: string): string {
  const body = err instanceof HttpErrorResponse ? err.error : (err as { error?: unknown } | null)?.error;
  if (typeof body === 'string' && isSafePlainMessage(body)) return body.trim();
  if (body && typeof body === 'object' && 'error' in body) {
    const msg = (body as { error?: unknown }).error;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  return fallback;
}
