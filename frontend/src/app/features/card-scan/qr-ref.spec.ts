import { describe, expect, it } from 'vitest';
import { extractDirectRef } from './qr-ref';

describe('extractDirectRef', () => {
  it('recognizes a raw ALT card reference with surrounding whitespace', () => {
    expect(extractDirectRef('  ALT_CORE_B_AX_01_C  ')).toBe('ALT_CORE_B_AX_01_C');
  });

  it('extracts query parameter r from URLs', () => {
    expect(extractDirectRef('https://altered.gg/scan?r=ALT_ALIZE_B_MU_03_R1')).toBe('ALT_ALIZE_B_MU_03_R1');
  });

  it('extracts card references from /cards/ URLs', () => {
    expect(extractDirectRef('https://www.altered.gg/en-us/cards/ALT_CORE_B_YZ_04_U1')).toBe('ALT_CORE_B_YZ_04_U1');
  });

  it('returns null for arbitrary or opaque QR strings and non-ALT r parameters', () => {
    expect(extractDirectRef('https://qr.altered.gg/abc123')).toBeNull();
    expect(extractDirectRef('https://evil.example/scan?r=not-a-card')).toBeNull();
    expect(extractDirectRef('https://www.altered.gg/en-us/cards/alt_core_b_yz_04_u1')).toBe('ALT_CORE_B_YZ_04_U1');
    expect(extractDirectRef('not a card ref')).toBeNull();
  });
});
