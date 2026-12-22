import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import { toSafeYoutubeUrl } from './youtube';

describe('toSafeYoutubeUrl', () => {
  it('accepts strict https youtube / youtube-nocookie embed URLs and rejects unsafe inputs', () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    expect(toSafeYoutubeUrl(sanitizer, 'https://www.youtube.com/embed/abc123_-X')).not.toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'https://www.youtube-nocookie.com/embed/abc123')).not.toBeNull();

    expect(toSafeYoutubeUrl(sanitizer, null)).toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'http://www.youtube.com/embed/abc123')).toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'https://www.youtube.com:8443/embed/abc123')).toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'https://user:pass@www.youtube.com/embed/abc123')).toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'https://www.youtube.com/watch?v=abc123')).toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'https://evil.example/embed/abc123')).toBeNull();
    expect(toSafeYoutubeUrl(sanitizer, 'javascript:alert(1)')).toBeNull();
  });
});
