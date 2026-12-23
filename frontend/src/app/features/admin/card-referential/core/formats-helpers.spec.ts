import { describe, expect, it } from 'vitest';
import { entityLabel } from './entity-labels';
import {
  banEntryKind,
  banlistGroupLabel,
  buildBanlists,
  formatBytes,
  formatDuration,
  formatsPublishOutcome,
  parseBanEntries,
  releaseConfirmTexts,
  safeHttpUrl,
  seasonActivationOutcome,
  seasonOptions,
  unpublishedPools,
} from './formats-helpers';
import { computeIndexBehind, isFullIndexBuild, latestPublishedBuild, latestPublishedFullBuild } from './release-status.service';
import { cleanDict, diffLocaleMap, errorMessage, formatDate, fullIndexConfirmOptions, normalizeText, parseNum, publicationBadge, statusBadgeTone } from './utils';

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
      { id: 9, status: 'Failed', releaseVersion: 12, mode: 'Full' },
      { id: 8, status: 'Published', releaseVersion: 4, mode: 'Full' },
      { id: 7, status: 'Published', releaseVersion: 11 },
      { id: 6, status: 'Published', releaseVersion: 11, mode: 'Full' },
    ];
    expect(latestPublishedBuild(builds)?.id).toBe(7);
    expect(latestPublishedFullBuild(builds)?.id).toBe(7);
    expect(computeIndexBehind([{ status: 'Published', version: 12 }], builds)).toBe(true);
    expect(computeIndexBehind([{ status: 'Published', version: 11 }], builds)).toBe(false);
    expect(computeIndexBehind([{ status: 'Published', version: 12 }], [...builds, { id: 10, status: 'Building', releaseVersion: 12, mode: 'Full' }])).toBe(false);

    // A NonUnique-only build satisfies the release freshness check while keeping latestPublishedFullBuild separate.
    const withFast12 = [...builds, { id: 11, status: 'Published', releaseVersion: 12, mode: 'NonUnique' }];
    expect(latestPublishedBuild(withFast12)?.id).toBe(11);
    expect(latestPublishedFullBuild(withFast12)?.id).toBe(7);
    expect(computeIndexBehind([{ status: 'Published', version: 12 }], withFast12)).toBe(false);
    expect(computeIndexBehind([{ status: 'Published', version: 13 }], withFast12)).toBe(true);
    expect(isFullIndexBuild({ mode: 'Full' })).toBe(true);
    expect(isFullIndexBuild({})).toBe(true);
    expect(isFullIndexBuild({ mode: 'NonUnique' })).toBe(false);
    expect(fullIndexConfirmOptions(12).message).toContain('v12');
    expect(fullIndexConfirmOptions(12).message).toContain('idGd');
    expect(fullIndexConfirmOptions(null).message).not.toContain('vnull');
  });

  it('produces localized outcomes and release confirm texts', () => {
    expect(formatsPublishOutcome({ version: 3, changed: false }).tone).toBe('neutral');
    expect(formatsPublishOutcome({ version: 4, changed: true, deckApi: { sent: true, status: 204 } }).tone).toBe('success');
    const fail = formatsPublishOutcome({ version: 5, changed: true, deckApi: { sent: false, status: 502, message: 'down.' } });
    expect(fail.tone).toBe('warning');
    expect(fail.text).toContain('HTTP 502');

    expect(seasonActivationOutcome({ season: 'S6', allowlistId: 'pool', deckApi: { sent: true, status: 200 } }).tone).toBe('success');
    expect(seasonActivationOutcome({ season: 'S6', allowlistId: 'pool', deckApi: { sent: false, status: 500 } }).tone).toBe('warning');

    const visualsOnly = releaseConfirmTexts(0, 3, 12);
    expect(visualsOnly.visuals).toContain('3');
    expect(visualsOnly.visuals).toContain('v12');
    const mixed = releaseConfirmTexts(4, 2, 13);
    expect(mixed.skip).toContain('4');
  });

  it('covers shared utils and entity labels', () => {
    expect(errorMessage(new Error('oops'))).toBe('oops');
    expect(errorMessage('raw')).toBe('raw');
    expect(parseNum('')).toBeNull();
    expect(parseNum(' 42 ')).toBe(42);
    expect(parseNum('abc')).toBeNull();
    expect(normalizeText('  a\r\nb  ')).toBe('a\nb');
    expect(cleanDict({ en_US: ' hi ', fr_FR: '   ' })).toEqual({ en_US: 'hi' });
    expect(diffLocaleMap({ en_US: 'a\r\nb', fr_FR: 'old' }, { en_US: ' a\nb ' })).toEqual({ fr_FR: '' });
    expect(diffLocaleMap({ en_US: 'x' }, { en_US: 'x' })).toBeNull();
    expect(formatDate('2026-12-01T10:30:00Z', 'fr')).toContain('2026');
    expect(formatDate('invalid')).toBe('');
    expect(statusBadgeTone('Published')).toBe('green');
    expect(statusBadgeTone('Failed')).toBe('red');
    expect(statusBadgeTone('Queued')).toBe('orange');
    expect(statusBadgeTone('Building')).toBe('blue');
    expect(publicationBadge(null).tone).toBe('neutral');
    expect(publicationBadge({ published: true, upToDate: false }).tone).toBe('orange');
    expect(publicationBadge({ published: true, upToDate: true }).tone).toBe('green');
    expect(entityLabel('cardFamily')).toBeTruthy();
    expect(entityLabel('customUnknown')).toBe('customUnknown');
  });
});
