import { describe, expect, it } from 'vitest';
import { buildCalendarCells, monthStart, toIsoDate, type EventsStatePayload } from './events-calendar';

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
});
