import { describe, expect, it } from 'vitest';
import { formatByteSize, formatDateTime, formatShortDate, slugify, utf8ByteLength } from './admin-format';

describe('admin-format helpers', () => {
  it('formats short dates using the provided locale and preserves UTC date-only strings', () => {
    expect(formatShortDate(null, 'fr')).toBe('—');
    expect(formatShortDate('', 'en')).toBe('—');
    expect(formatShortDate('2026-12-20', 'fr')).toBe('20/12/2026');
    expect(formatShortDate('2026-12-20', 'en')).toBe('20/12/2026');
    expect(formatShortDate('not-a-date', 'fr')).toBe('not-a-date');
  });

  it('formats timestamps with optional time', () => {
    expect(formatDateTime(null, 'fr')).toBe('');
    expect(formatDateTime('invalid', 'fr')).toBe('');
    expect(formatDateTime('2026-05-04T10:30:00Z', 'fr', { withTime: false })).toBe('04/05/2026');
    expect(formatDateTime('2026-05-04T10:30:00Z', 'en', { withTime: true })).toContain('04/05/2026');
  });

  it('formats byte sizes with locale units', () => {
    expect(formatByteSize(null, 'fr')).toBe('');
    expect(formatByteSize(-1, 'fr')).toBe('');
    expect(formatByteSize(512, 'fr')).toBe('512 o');
    expect(formatByteSize(47 * 1024, 'fr')).toBe('47.0 Ko');
    expect(formatByteSize(512, 'en')).toBe('512 B');
    expect(formatByteSize(78_960_000, 'en')).toBe('75.3 MB');
  });

  it('slugifies accented strings and computes UTF-8 byte lengths', () => {
    expect(slugify('  Événements & Tournois!  ')).toBe('evenements-tournois');
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('🎮')).toBe(4);
  });
});
