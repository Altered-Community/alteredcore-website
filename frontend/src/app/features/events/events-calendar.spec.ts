import { describe, expect, it } from 'vitest';
import {
  buildCalendarCells,
  formatEventStartLocal,
  monthStart,
  toIsoDate,
  type EventsStatePayload,
} from './events-calendar';

function makePayload(overrides: Partial<EventsStatePayload> = {}): EventsStatePayload {
  return {
    error: false,
    isSearch: false,
    totalResults: 0,
    physical: [],
    bga: [],
    bgaExportedAt: null,
    bgaFilterOpts: { formats: [], decks: [], paces: [] },
    bgaListUrl: '',
    frontierSeasons: [],
    frontierLogoUrl: '',
    eventBrands: [],
    ...overrides,
  };
}

describe('events-calendar', () => {
  it('computes monthStart and toIsoDate cleanly', () => {
    const start = monthStart(new Date(2026, 2, 18));
    expect(toIsoDate(start)).toBe('2026-03-01');
  });

  it('builds a Monday-aligned grid with padding cells, Frontier seasons, and source filtering', () => {
    // 2026-04-01 is a Wednesday -> 2 leading blank cells (Mon, Tue), 30 days, plus 3 trailing blanks = 35 cells
    const payload = makePayload({
      physical: [
        {
          id: 'p1',
          name: 'Lyon Regional',
          date: '2026-04-10T10:00:00Z',
          formattedDate: '10:00',
          start_instant_iso: null,
          start_has_time: true,
          location: 'Lyon',
          format: 'Standard',
          players: '32',
          distance: null,
          description: '',
          url: '/e/1',
          source: 'physical',
        },
      ],
      bga: [
        {
          id: 42,
          name: 'Arena Cup',
          series: 'Frontier',
          date: '2026-04-10',
          start_instant_iso: null,
          start_has_time: false,
          format: 'Arena',
          deck_format: 'Constructed',
          game_mode: 'Normal',
          game_pace: 'Real-time',
          max_players: 64,
          url: 'https://bga.example/42',
          frontierColor: '#ff0000',
          source: 'bga',
        },
      ],
      frontierSeasons: [
        {
          id: 's1',
          name: 'Season Alpha',
          start_date: '2026-04-09',
          end_date: '2026-04-12',
          color: '#123456',
        },
      ],
    });

    const allCells = buildCalendarCells(payload, new Date(2026, 3, 1), 'all', '2026-04-10');
    expect(allCells.length).toBe(35);
    expect(allCells[0].inMonth).toBe(false);
    expect(allCells[1].inMonth).toBe(false);

    const day9 = allCells.find((c) => c.dateKey === '2026-04-09');
    expect(day9?.frontierColor).toBe('#123456');
    expect(day9?.frontierStartLabel).toBe('Season Alpha');

    const day10 = allCells.find((c) => c.dateKey === '2026-04-10');
    expect(day10?.isToday).toBe(true);
    expect(day10?.physicalCount).toBe(1);
    expect(day10?.bgaCount).toBe(1);
    expect(day10?.hasEvents).toBe(true);
    expect(day10?.events.map((e) => e.id)).toEqual(['p-p1', 'b-42']);

    const bgaOnly = buildCalendarCells(payload, new Date(2026, 3, 1), 'bga', '2026-04-10');
    const bgaDay10 = bgaOnly.find((c) => c.dateKey === '2026-04-10');
    expect(bgaDay10?.physicalCount).toBe(0);
    expect(bgaDay10?.bgaCount).toBe(1);
  });

  it('formats start_instant_iso into local timezone for timed events and literal UTC date for date-only events', () => {
    const iso = '2026-05-15T18:30:00Z';
    const expectedWithTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso));
    const expectedDateOnly = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2026, 4, 15)),
    );

    expect(formatEventStartLocal(iso, true, 'en-US', 'fallback')).toBe(expectedWithTime);
    expect(formatEventStartLocal(iso, false, 'en-US', 'fallback')).toBe(expectedDateOnly);
    expect(formatEventStartLocal('2026-05-14T15:00:00Z', false, 'en-US', 'fallback', '2026-05-15')).toBe(expectedDateOnly);
    expect(formatEventStartLocal(null, true, 'en-US', 'fallback')).toBe('fallback');
    expect(formatEventStartLocal('not-a-date', true, 'en-US', 'fallback')).toBe('fallback');
  });

  it('buckets timed events by local date of start_instant_iso and keeps date-only physical events on their literal day', () => {
    const timedIso = '2026-05-15T23:30:00Z';
    const expectedTimedKey = toIsoDate(new Date(timedIso));
    const payload = makePayload({
      physical: [
        {
          id: 'tokyo-date-only',
          name: 'Tokyo Store Cup',
          date: '2026-05-15',
          formattedDate: '15/05/2026',
          start_instant_iso: '2026-05-14T15:00:00Z',
          start_has_time: false,
          location: 'Tokyo',
          format: 'Standard',
          players: '16',
          distance: null,
          description: '',
          url: '',
          source: 'physical',
        },
      ],
      bga: [
        {
          id: 500,
          name: 'Late Night Open',
          series: '',
          date: '2026-05-10', // intentionally different from start_instant_iso local date
          start_instant_iso: timedIso,
          start_has_time: true,
          format: 'Swiss',
          deck_format: 'Standard',
          game_mode: 'Normal',
          game_pace: 'Real-Time',
          max_players: 32,
          url: 'https://bga.example/500',
          frontierColor: null,
          source: 'bga',
        },
      ],
    });

    const cells = buildCalendarCells(payload, new Date(2026, 4, 1), 'all', '2026-05-01', 'en-US');
    const timedCell = cells.find((c) => c.dateKey === expectedTimedKey);
    expect(timedCell?.events.some((e) => e.id === 'b-500')).toBe(true);
    expect(cells.find((c) => c.dateKey === '2026-05-10')?.events.some((e) => e.id === 'b-500')).toBe(false);

    const physCell = cells.find((c) => c.dateKey === '2026-05-15');
    const tokyo = physCell?.events.find((e) => e.id === 'p-tokyo-date-only');
    expect(tokyo).toBeDefined();
    expect(tokyo?.timeLabel).toContain('15');
  });

  it('hides Frontier seasons on physical-only filter and repeats ribbon on day 1 of multi-month seasons', () => {
    const payload = makePayload({
      bga: [
        {
          id: 99,
          name: 'Frontier Weekly',
          series: 'Frontier League',
          date: '2026-05-03',
          start_instant_iso: '2026-05-03T17:00:00Z',
          start_has_time: true,
          format: 'Swiss',
          deck_format: 'Frontier',
          game_mode: 'Normal',
          game_pace: 'Real-Time',
          max_players: 32,
          allow_undo: false,
          game_duration: '25 min',
          progress: 0.45,
          status: 'progress',
          url: 'https://bga.example/99',
          frontierColor: '#2f6fed',
          source: 'bga',
        },
      ],
      frontierSeasons: [
        {
          id: 'fs1',
          name: 'Frontier #4',
          start_date: '2026-04-20',
          end_date: '2026-05-10',
          color: '#2f6fed',
        },
      ],
    });

    const mayAll = buildCalendarCells(payload, new Date(2026, 4, 1), 'all', '2026-05-01', 'en-US');
    const may1 = mayAll.find((c) => c.dateKey === '2026-05-01');
    expect(may1?.frontierColor).toBe('#2f6fed');
    expect(may1?.frontierStartLabel).toBe('Frontier #4');
    expect(may1?.frontierShortLabel).toBe('#4');
    expect(may1?.frontierSeasons.length).toBe(1);

    const may3 = mayAll.find((c) => c.dateKey === '2026-05-03');
    expect(may3?.frontierStartLabel).toBeNull();
    expect(may3?.events[0].frontierColor).toBe('#2f6fed');
    expect(may3?.events[0].allowUndo).toBe(false);
    expect(may3?.events[0].gameDuration).toBe('25 min');
    expect(may3?.events[0].progress).toBe(0.45);
    expect(may3?.events[0].gameMode).toBe('Normal');

    const mayPhysical = buildCalendarCells(payload, new Date(2026, 4, 1), 'physical', '2026-05-01', 'en-US');
    const physMay1 = mayPhysical.find((c) => c.dateKey === '2026-05-01');
    expect(physMay1?.frontierColor).toBeNull();
    expect(physMay1?.frontierStartLabel).toBeNull();
    expect(physMay1?.frontierSeasons).toEqual([]);
  });

  it('matches eventBrands on calendar cells and day items including show_every_weekday recurrence', () => {
    // 2026-05-04 is a Monday, so 2026-05-11 and 2026-05-18 are also Mondays
    const payload = makePayload({
      bga: [
        {
          id: 7,
          name: 'Monday Cup #1',
          series: 'Re:Union Cup',
          date: '2026-05-04',
          start_instant_iso: '2026-05-04T19:00:00Z',
          start_has_time: true,
          format: 'Swiss',
          deck_format: 'Standard',
          game_mode: 'Normal',
          game_pace: 'Real-Time',
          max_players: 64,
          url: 'https://bga.example/7',
          frontierColor: null,
          source: 'bga',
        },
      ],
      eventBrands: [
        {
          id: 'b1',
          name: 'Re:Union',
          match_name: 'Monday Cup',
          match_series: '',
          source: 'bga',
          show_every_weekday: true,
          logo_url: '/uploads/brand_reunion.png',
        },
      ],
    });

    const cells = buildCalendarCells(payload, new Date(2026, 4, 1), 'all', '2026-05-01', 'en-US');
    const mon4 = cells.find((c) => c.dateKey === '2026-05-04');
    const tue5 = cells.find((c) => c.dateKey === '2026-05-05');
    const mon11 = cells.find((c) => c.dateKey === '2026-05-11');

    expect(mon4?.brands.map((b) => b.id)).toEqual(['b1']);
    expect(mon4?.events[0].brandLogoUrl).toBe('/uploads/brand_reunion.png');
    expect(tue5?.brands).toEqual([]);
    // Recurring weekday brand appears on other Mondays of the same month
    expect(mon11?.brands.map((b) => b.id)).toEqual(['b1']);

    // Hidden when filtering physical only
    const physCells = buildCalendarCells(payload, new Date(2026, 4, 1), 'physical', '2026-05-01', 'en-US');
    expect(physCells.find((c) => c.dateKey === '2026-05-11')?.brands).toEqual([]);
  });

  it('labels the newly starting Frontier season when two seasons overlap and falls back on invalid locales (NCP-007, NCP-008)', () => {
    const payload = makePayload({
      frontierSeasons: [
        { id: 's1', name: 'Frontier #1', start_date: '2026-05-01', end_date: '2026-05-20', color: '#111111' },
        { id: 's2', name: 'Frontier #2', start_date: '2026-05-10', end_date: '2026-05-30', color: '#222222' },
      ],
    });
    const cells = buildCalendarCells(payload, new Date(2026, 4, 1), 'all', '2026-05-01', 'invalid_locale!!!');
    expect(cells.find((c) => c.dateKey === '2026-05-01')?.frontierStartLabel).toBe('Frontier #1');
    const overlapStart = cells.find((c) => c.dateKey === '2026-05-10');
    expect(overlapStart?.frontierStartLabel).toBe('Frontier #2');
    expect(overlapStart?.frontierColor).toBe('#222222');
    expect(cells.find((c) => c.dateKey === '2026-05-12')?.frontierStartLabel).toBeNull();
  });
});
