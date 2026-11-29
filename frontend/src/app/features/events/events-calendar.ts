export interface PhysicalEvent {
  id: string;
  name: string;
  date: string;
  formattedDate: string;
  start_instant_iso: string | null;
  start_has_time: boolean;
  location: string;
  format: string;
  players: string;
  distance: number | null;
  description: string;
  url: string;
  source: 'physical';
}

export interface BgaEvent {
  id: string | number;
  name: string;
  series: string;
  date: string;
  start_instant_iso: string | null;
  start_has_time: boolean;
  format: string;
  deck_format: string;
  game_mode: string;
  game_pace: string;
  max_players: number | null;
  url: string;
  frontierColor: string | null;
  source: 'bga';
}

export interface FrontierSeason {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  color: string;
}

export interface EventsStatePayload {
  error: boolean;
  isSearch: boolean;
  totalResults: number;
  physical: PhysicalEvent[];
  bga: BgaEvent[];
  bgaExportedAt: string | null;
  bgaFilterOpts: {
    formats: string[];
    decks: string[];
    paces: string[];
  };
  bgaListUrl: string;
  frontierSeasons: FrontierSeason[];
  frontierLogoUrl: string;
}

export type EventsTab = 'calendar' | 'physical' | 'bga';
export type SourceFilter = 'all' | 'physical' | 'bga';

export interface CalendarEventItem {
  id: string;
  name: string;
  dateKey: string;
  timeLabel: string;
  subtitle: string;
  url: string;
  source: 'physical' | 'bga';
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inMonth: boolean;
  isToday: boolean;
  frontierColor: string | null;
  frontierStartLabel: string | null;
  physicalCount: number;
  bgaCount: number;
  hasEvents: boolean;
  events: CalendarEventItem[];
}

export function monthStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function blankCell(dateKey: string): CalendarCell {
  return {
    dateKey,
    dayNumber: 0,
    inMonth: false,
    isToday: false,
    frontierColor: null,
    frontierStartLabel: null,
    physicalCount: 0,
    bgaCount: 0,
    hasEvents: false,
    events: [],
  };
}

/** Builds a Monday-aligned calendar grid for `month`, merging filtered events and Frontier seasons. */
export function buildCalendarCells(
  payload: EventsStatePayload | null,
  monthDate: Date,
  sourceFilter: SourceFilter,
  today = toIsoDate(new Date()),
): CalendarCell[] {
  const start = monthStart(monthDate);
  const year = start.getFullYear();
  const month = start.getMonth();
  const firstWeekday = (start.getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const byDate = new Map<string, CalendarEventItem[]>();
  const appendItem = (item: CalendarEventItem) => {
    const list = byDate.get(item.dateKey) ?? [];
    list.push(item);
    byDate.set(item.dateKey, list);
  };

  if (payload) {
    if (sourceFilter !== 'bga') {
      for (const ev of payload.physical) {
        const dk = (ev.date || '').slice(0, 10);
        if (!dk) continue;
        appendItem({
          id: `p-${ev.id}`,
          name: ev.name,
          dateKey: dk,
          timeLabel: ev.formattedDate,
          subtitle: ev.location || ev.format,
          url: ev.url,
          source: 'physical',
        });
      }
    }
    if (sourceFilter !== 'physical') {
      for (const ev of payload.bga) {
        const dk = (ev.date || '').slice(0, 10);
        if (!dk) continue;
        appendItem({
          id: `b-${String(ev.id)}`,
          name: ev.name,
          dateKey: dk,
          timeLabel: ev.game_pace || ev.format,
          subtitle: ev.deck_format || ev.series,
          url: ev.url,
          source: 'bga',
        });
      }
    }
  }

  const seasons = payload?.frontierSeasons ?? [];
  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push(blankCell(`blank-pre-${i}`));
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = toIsoDate(new Date(year, month, d));
    const season = seasons.find((s) => dateKey >= s.start_date && dateKey <= s.end_date) ?? null;
    const cellEvents = byDate.get(dateKey) ?? [];
    let physical = 0;
    let bga = 0;
    for (const ev of cellEvents) {
      if (ev.source === 'physical') physical++;
      else bga++;
    }
    cells.push({
      dateKey,
      dayNumber: d,
      inMonth: true,
      isToday: dateKey === today,
      frontierColor: season?.color ?? null,
      frontierStartLabel: season && dateKey === season.start_date ? season.name : null,
      physicalCount: physical,
      bgaCount: bga,
      hasEvents: cellEvents.length > 0,
      events: cellEvents,
    });
  }
  const rem = cells.length % 7;
  if (rem !== 0) {
    for (let i = 0; i < 7 - rem; i++) {
      cells.push(blankCell(`blank-post-${i}`));
    }
  }
  return cells;
}
