import { QR_CACHE_MAX, qrModules, qrVersion } from './unique-layout';

describe('unique-layout QR helpers', () => {
  it('measures UTF-8 byte length rather than UTF-16 code units in qrVersion()', () => {
    // 10 ASCII chars -> 10 + 3 = 13 <= 14 (version 1).
    expect(qrVersion('a'.repeat(10))).toBe(1);
    // 10 2-byte UTF-8 chars -> 20 + 3 = 23 <= 26 (version 2, would be 1 with .length).
    expect(qrVersion('é'.repeat(10))).toBe(2);
    // 24-char ASCII reference -> 27 bytes -> version 3.
    expect(qrVersion('ALT_EOLE_B_OR_109_U_3741')).toBe(3);
  });

  it('returns an empty QR instead of throwing when input overflows version 10 capacity', () => {
    expect(qrModules('X'.repeat(300))).toEqual({ size: 0, path: '' });
    expect(qrModules('😀'.repeat(120))).toEqual({ size: 0, path: '' });
  });

  it('generates and LRU-caches valid references past QR_CACHE_MAX without throwing', () => {
    const first = qrModules('ALT_CORE_B_AX_01_U_1');
    expect(first.size).toBeGreaterThan(0);
    expect(first.path.startsWith('M')).toBe(true);
    expect(qrModules('ALT_CORE_B_AX_01_U_1')).toBe(first);

    for (let i = 0; i <= QR_CACHE_MAX + 5; i++) {
      const mod = qrModules(`ALT_CORE_B_AX_01_U_${1000 + i}`);
      expect(mod.size).toBeGreaterThan(0);
    }
    // Evicted first key is recomputed as a fresh object.
    const recomputed = qrModules('ALT_CORE_B_AX_01_U_1');
    expect(recomputed).toEqual(first);
    expect(recomputed).not.toBe(first);
  });
});
