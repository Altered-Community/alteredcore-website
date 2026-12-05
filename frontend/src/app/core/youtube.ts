import type { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

/** Validate a YouTube embed URL before bypassing Angular resource URL sanitization. */
export function toSafeYoutubeUrl(sanitizer: DomSanitizer, url: string | null): SafeResourceUrl | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.port || parsed.username || parsed.password) return null;
    if (parsed.hostname !== 'www.youtube.com' && parsed.hostname !== 'www.youtube-nocookie.com') return null;
    if (!/^\/embed\/[A-Za-z0-9_-]+$/.test(parsed.pathname)) return null;
    return sanitizer.bypassSecurityTrustResourceUrl(parsed.href);
  } catch {
    return null;
  }
}
