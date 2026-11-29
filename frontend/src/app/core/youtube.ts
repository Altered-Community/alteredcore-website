import type { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

/** Validate a YouTube embed URL before bypassing Angular resource URL sanitization. */
export function toSafeYoutubeUrl(sanitizer: DomSanitizer, url: string | null): SafeResourceUrl | null {
  if (!url) return null;
  if (!/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]+/.test(url)) return null;
  return sanitizer.bypassSecurityTrustResourceUrl(url);
}
