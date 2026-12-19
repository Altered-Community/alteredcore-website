import {
  EXTRA_MAIN_LINE_CHARS,
  effectFontPx,
  frameVariantOf,
  qrModules,
  qrVersion,
  rawEffectLength,
  selectFrameType,
} from '@ac/card-renderer';
import type { Card } from './models';

const QR_CACHE_MAX = 500;

function uniqueFrame(card: Card): 'T1' | 'T2' | 'T3' | 'T4' {
  return frameVariantOf(selectFrameType(card, 'fr'));
}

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

describe('unique-layout frame & font sizing for 4-line uniques', () => {
  const card = (mainEffect: string, echoEffect = ''): Card => ({
    reference: 'ALT_BISE_B_AX_01_U_1',
    name: 'Test',
    mainEffect: { fr: mainEffect, en: mainEffect },
    echoEffect: echoEffect ? { fr: echoEffect, en: echoEffect } : [],
  });

  it('normalizes double spaces, LF, and CRLF identically in rawEffectLength()', () => {
    const dbl = '{H} Ligne 1.  {J} Ligne 2.  {R} Ligne 3.';
    const lf = '{H} Ligne 1.\n{J} Ligne 2.\n{R} Ligne 3.';
    const crlf = '{H} Ligne 1.\r\n{J} Ligne 2.\r\n{R} Ligne 3.';
    expect(rawEffectLength(lf)).toBe(rawEffectLength(dbl));
    expect(rawEffectLength(crlf)).toBe(rawEffectLength(dbl));
  });

  it('keeps short frames (T1/T3) for 1-3 short lines and switches to tall frames (T2/T4) at 4+ lines', () => {
    const threeShort = 'Je suis [Gigant].  {H} Piochez.  {R} [Ravitaillez].';
    const fourShortDbl = 'Je suis [Gigant].  Je suis [Coriace 1].  {H} Piochez.  {R} [Ravitaillez].';
    const fourShortLf = 'Je suis [Gigant].\nJe suis [Coriace 1].\n{H} Piochez.\n{R} [Ravitaillez].';

    expect(rawEffectLength(fourShortDbl)).toBeLessThan(200);
    expect(uniqueFrame(card(threeShort))).toBe('T3');
    expect(uniqueFrame(card(threeShort, '{D} : Piochez.'))).toBe('T1');

    expect(uniqueFrame(card(fourShortDbl))).toBe('T4');
    expect(uniqueFrame(card(fourShortDbl, '{D} : Piochez.'))).toBe('T2');
    expect(uniqueFrame(card(fourShortLf))).toBe('T4');
    expect(uniqueFrame(card(fourShortLf, '{D} : Piochez.'))).toBe('T2');
  });

  it('keeps 1-3 line font steps intact and applies line penalty + small steps for 4+ lines and extreme lengths', () => {
    // 1-3 lines: unchanged up to 420+
    expect(effectFontPx(179, 3)).toBe(31);
    expect(effectFontPx(180, 3)).toBe(28);
    expect(effectFontPx(250, 3)).toBe(25);
    expect(effectFontPx(330, 3)).toBe(22);
    expect(effectFontPx(420, 3)).toBe(19);
    expect(effectFontPx(520, 3)).toBe(17);
    expect(effectFontPx(640, 3)).toBe(15);

    // 4 lines: adds EXTRA_MAIN_LINE_CHARS (65)
    expect(EXTRA_MAIN_LINE_CHARS).toBe(65);
    expect(effectFontPx(114, 4)).toBe(31);
    expect(effectFontPx(168, 4)).toBe(28); // e.g. 3746684 (was 31px on T1)
    expect(effectFontPx(194, 4)).toBe(25); // e.g. 3745048 (was 28px on T3)
    expect(effectFontPx(265, 4)).toBe(22); // e.g. 4254478 (was 25px on T2)
    expect(effectFontPx(576, 4)).toBe(15); // e.g. 1512366 (576 + 65 = 641 -> 15px)
  });
});
