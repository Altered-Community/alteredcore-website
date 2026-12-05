import { HttpErrorResponse } from '@angular/common/http';
import { extractApiError } from './api-error';

describe('extractApiError', () => {
  it('reads nested error strings from HttpErrorResponse and plain error wrappers, else returns fallback', () => {
    const httpObj = new HttpErrorResponse({ status: 400, error: { error: 'Invalid input' } });
    expect(extractApiError(httpObj, 'Fallback')).toBe('Invalid input');

    const httpStr = new HttpErrorResponse({ status: 400, error: 'Plain error' });
    expect(extractApiError(httpStr, 'Fallback')).toBe('Plain error');

    expect(extractApiError({ error: { error: 'Wrapped error' } }, 'Fallback')).toBe('Wrapped error');
    expect(extractApiError({ error: { error: '   ' } }, 'Fallback')).toBe('Fallback');
    expect(extractApiError(null, 'Fallback')).toBe('Fallback');
  });

  it('rejects raw HTML error pages and overly long string bodies', () => {
    const htmlErr = new HttpErrorResponse({ status: 502, error: '<!DOCTYPE html><html><body>Bad Gateway</body></html>' });
    expect(extractApiError(htmlErr, 'Fallback')).toBe('Fallback');

    const longErr = new HttpErrorResponse({ status: 500, error: 'x'.repeat(400) });
    expect(extractApiError(longErr, 'Fallback')).toBe('Fallback');
  });
});
