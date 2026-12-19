import { describe, expect, it } from 'vitest';
import {
  banEntryKind,
  banlistGroupLabel,
  buildBanlists,
  formatBytes,
  formatDuration,
  parseBanEntries,
  safeHttpUrl,
  seasonOptions,
  unpublishedPools,
} from './formats-helpers';
import { computeIndexBehind, latestPublishedBuild } from './release-status.service';

describe('formats-helpers', () => {
  it('validates safe HTTP URLs', () => {
    expect(safeHttpUrl('https://cdn.altered.re/formats.json')).toBe('https://cdn.altered.re/formats.json');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,x')).toBeNull();
    expect(safeHttpUrl('https://')).toBeNull();
    expect(safeHttpUrl('https://a.test/bad\nline')).toBeNull();
  });

  it('formats durations and bytes', () => {
    expect(formatDuration('2026-12-01T10:00:00Z', '2026-12-01T10:01:05Z')).toBe('1 min 05 s');
    expect(formatDuration('2026-12-01T10:00:00Z', '2026-12-01T10:00:42Z')).toBe('42 s');
    expect(formatDuration('2026-12-01T10:00:00Z', null)).toBe('');
    expect(formatBytes(78_960_000)).toBe('75.3 MB');
    expect(formatBytes(512)).toBe('512 B');
  });

  it('builds banlists, parses entries, and classifies entry kinds', () => {
    const lists = buildBanlists({
      banlistGroups: [
        { code: 'constructed', label: 'NUC · Standard · Frontier', formats: ['standard', 'frontier'], banned: [], suspended: ['BR_34_C'] },
      ],
      formats: [
        { code: 'standard', label: 'Standard', banlistGroup: 'constructed', banned: ['AX_04'], suspended: [] },
        { code: 'frontier', label: 'Frontier', banlistGroup: 'constructed', banned: [], suspended: [], seasons: [{ code: 'S2', label: 'Saison 2', banned: ['AX_04_C'], suspended: [] }] },
        { code: 'casual', label: 'Casual', banned: [], suspended: [], allowSuspended: true },
        { code: 'sealed', label: 'Sealed', banned: [], suspended: [], allowBanned: true, allowSuspended: true },
      ],
    });
    expect(lists.map((l) => l.key)).toEqual(['group:constructed', 'standard', 'frontier', 'frontier:S2', 'casual']);
    expect(banlistGroupLabel(lists, 'constructed')).toBe('NUC · Standard · Frontier');
    expect(parseBanEntries(' ax_04\r\nOR_27_R1, ALT_CORE_B_AX_04_U_3463;ax_04 \n\n')).toEqual([
      'AX_04',
      'OR_27_R1',
      'ALT_CORE_B_AX_04_U_3463',
    ]);
    expect(['BR_06', 'OR_27_R1', 'ALT_CORE_B_AX_04_R2', 'ALT_CORE_B_AX_04_U_3463', 'FAN_RUA1_B_AX_01_U_42'].map(banEntryKind)).toEqual([
      'family',
      'familyRarity',
      'print',
      'unique',
      'unique',
    ]);
  });

  it('detects unpublished pools and season options', () => {
    const frontier = {
      code: 'frontier',
      currentSeason: 'S5',
      seasons: [
        { code: 'S4', label: 'Saison 4', allowlistId: 'frontier_s04' },
        { code: 'S5', label: 'Saison 5', allowlistId: 'frontier_s05' },
        { code: 'S6', label: 'Saison 6', allowlistId: 'frontier_s06' },
      ],
    };
    const allowlists = [
      { id: 'frontier_s04', publishedVersion: 1 },
      { id: 'frontier_s05', publishedVersion: 2 },
      { id: 'frontier_s06', publishedVersion: null },
    ];
    expect(unpublishedPools([frontier], allowlists)).toEqual(['frontier_s06 (frontier S6)']);
    expect(seasonOptions(frontier, allowlists).map((o) => [o.code, o.published, o.current])).toEqual([
      ['S4', true, false],
      ['S5', true, true],
      ['S6', false, false],
    ]);
  });

  it('computes release/index behind status and latest published build', () => {
    const builds = [
      { id: 9, status: 'Failed', releaseVersion: 12 },
      { id: 8, status: 'Published', releaseVersion: 4 },
      { id: 7, status: 'Published', releaseVersion: 11 },
      { id: 6, status: 'Published', releaseVersion: 11 },
    ];
    expect(latestPublishedBuild(builds)?.id).toBe(7);
    expect(computeIndexBehind([{ status: 'Published', version: 12 }], builds)).toBe(true);
    expect(computeIndexBehind([{ status: 'Published', version: 11 }], builds)).toBe(false);
    expect(computeIndexBehind([{ status: 'Published', version: 12 }], [...builds, { id: 10, status: 'Building', releaseVersion: 12 }])).toBe(false);
  });
});
