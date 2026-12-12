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
  allow_undo?: boolean | null;
  game_duration?: string | null;
  progress?: number | null;
  status?: string;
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

export interface EventBrand {
  id: string;
  name: string;
  match_name: string;
  match_series: string;
  source: 'all' | 'bga' | 'physical';
  show_every_weekday: boolean;
  logo_url: string;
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
  eventBrands?: EventBrand[];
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
  startInstantIso: string | null;
  startHasTime: boolean;
  formattedDate: string;
  location: string;
  format: string;
  players: string;
  distance: number | null;
  series: string;
  deckFormat: string;
  gameMode: string;
  gamePace: string;
  maxPlayers: number | null;
  allowUndo: boolean | null;
  gameDuration: string | null;
  progress: number | null;
  status: string;
  frontierColor: string | null;
  brandLogoUrl: string | null;
  brandName: string | null;
}

export interface CalendarCell {
  dateKey: string;
  dayNumber: number;
  inMonth: boolean;
  isToday: boolean;
  frontierColor: string | null;
  frontierStartLabel: string | null;
  frontierShortLabel: string | null;
  frontierSeasons: FrontierSeason[];
  brands: EventBrand[];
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

/**
 * Derives the calendar `YYYY-MM-DD` bucket key for an event.
 * Timed events with a valid UTC `start_instant_iso` are bucketed in the visitor's local timezone
 * so cell placement matches the rendered local start time.
 */
export function eventDateKey(
  date: string,
  startInstantIso: string | null | undefined,
  startHasTime: boolean,
): string {
  if (startHasTime && startInstantIso) {
    const d = new Date(startInstantIso);
    if (!Number.isNaN(d.getTime())) return toIsoDate(d);
  }
  return (date || '').slice(0, 10);
}

function parseLiteralIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(y, m - 1, day));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== day) return null;
  return d;
}

/**
 * Formats an event start date via `Intl.DateTimeFormat`:
 * - When `hasTime` is true, renders `iso` in the visitor's local timezone with date + time.
 * - When `hasTime` is false (date-only), formats from the literal `YYYY-MM-DD` parts using
 *   `timeZone: 'UTC'` (preferring `literalDate` over `iso` so venue-midnight UTC offsets never
 *   shift the calendar day by one).
 */
const DTF_CACHE = new Map<string, Intl.DateTimeFormat>();
const DTF_CACHE_LIMIT = 64;

/** Returns a cached `Intl.DateTimeFormat` instance, normalizing `_` locales and falling back to `en-US` on invalid tags. */
export function cachedDateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const normalized = (locale || 'en-US').trim().replace(/_/g, '-') || 'en-US';
  const key = `${normalized}|${JSON.stringify(options)}`;
  const hit = DTF_CACHE.get(key);
  if (hit) return hit;
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat(normalized, options);
  } catch {
    fmt = new Intl.DateTimeFormat('en-US', options);
  }
  if (DTF_CACHE.size >= DTF_CACHE_LIMIT) DTF_CACHE.clear();
  DTF_CACHE.set(key, fmt);
  return fmt;
}

/** Safely formats `date` using a cached `Intl.DateTimeFormat`, returning `fallback` on any formatting failure. */
export function safeFormatDate(
  locale: string,
  options: Intl.DateTimeFormatOptions,
  date: Date,
  fallback = '',
): string {
  if (Number.isNaN(date.getTime())) return fallback;
  try {
    return cachedDateTimeFormat(locale, options).format(date);
  } catch {
    return fallback;
  }
}

export function formatEventStartLocal(
  iso: string | null | undefined,
  hasTime: boolean,
  locale: string,
  fallback = '',
  literalDate?: string | null,
): string {
  if (!hasTime) {
    const literal = parseLiteralIsoDate(literalDate) ?? parseLiteralIsoDate(iso);
    if (!literal) return fallback;
    return safeFormatDate(locale, { dateStyle: 'long', timeZone: 'UTC' }, literal, fallback);
  }
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return safeFormatDate(locale, { dateStyle: 'long', timeStyle: 'short' }, d, fallback);
}

/** Compact label for narrow mobile calendar cells (e.g. "Frontier #4" -> "#4", "Season 3" -> "S3"). */
export function frontierShortLabel(name: string): string {
  const raw = (name || '').trim();
  if (!raw) return '';
  const hash = raw.match(/#\s*(\d+)/);
  if (hash) return `#${hash[1]}`;
  const trailing = raw.match(/(\d+)\s*$/);
  if (trailing) return `S${trailing[1]}`;
  return raw.length > 6 ? `${raw.slice(0, 5)}…` : raw;
}

export function eventMatchesBrand(
  ev: { name?: string; series?: string; source?: string },
  brand: EventBrand,
): boolean {
  if (!ev || !brand) return false;
  if (brand.source === 'bga' && ev.source !== 'bga') return false;
  if (brand.source === 'physical' && ev.source === 'bga') return false;
  const name = (ev.name || '').toLowerCase();
  const series = (ev.series || '').toLowerCase();
  const nameNeedle = (brand.match_name || '').toLowerCase();
  const seriesNeedle = (brand.match_series || '').toLowerCase();
  if (!nameNeedle && !seriesNeedle) return false;
  if (nameNeedle && !name.includes(nameNeedle) && !series.includes(nameNeedle)) return false;
  if (seriesNeedle && !series.includes(seriesNeedle)) return false;
  return true;
}

export function brandsForEvent(
  ev: { name?: string; series?: string; source?: string },
  brands: readonly EventBrand[],
): EventBrand[] {
  return brands.filter((brand) => Boolean(brand.logo_url) && eventMatchesBrand(ev, brand));
}

function seasonsForDate(dateKey: string, seasons: readonly FrontierSeason[]): FrontierSeason[] {
  return seasons.filter(
    (s) => Boolean(s.start_date && s.end_date) && dateKey >= s.start_date && dateKey <= s.end_date,
  );
}

function isFrontierDeckFormat(deckFormat: string | null | undefined): boolean {
  return (deckFormat || '').toLowerCase().includes('frontier');
}

function weekdayFillsForMonth(
  byDate: Map<string, CalendarEventItem[]>,
  brands: readonly EventBrand[],
  year: number,
  month: number,
): Map<string, Set<number>> {
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const fills = new Map<string, Set<number>>();
  for (const brand of brands) {
    if (!brand.logo_url || !brand.show_every_weekday || brand.source === 'physical') continue;
    const weekdays = new Set<number>();
    for (const [ds, events] of byDate.entries()) {
      if (!ds.startsWith(prefix)) continue;
      if (events.some((ev) => eventMatchesBrand(ev, brand))) {
        weekdays.add(new Date(`${ds}T12:00:00`).getDay());
      }
    }
    fills.set(brand.id, weekdays);
  }
  return fills;
}

function dayMatchingBrands(
  events: readonly CalendarEventItem[],
  dateKey: string,
  sourceFilter: SourceFilter,
  brands: readonly EventBrand[],
  weekdayFills: Map<string, Set<number>>,
): EventBrand[] {
  const weekday = new Date(`${dateKey}T12:00:00`).getDay();
  const matched: EventBrand[] = [];
  const seen = new Set<string>();
  for (const brand of brands) {
    if (!brand.logo_url || seen.has(brand.id)) continue;
    let show = events.some((ev) => eventMatchesBrand(ev, brand));
    if (!show && weekdayFills.get(brand.id)?.has(weekday) && sourceFilter !== 'physical') {
      show = brand.source !== 'physical';
    }
    if (show) {
      seen.add(brand.id);
      matched.push(brand);
    }
  }
  return matched;
}

function blankCell(dateKey: string): CalendarCell {
  return {
    dateKey,
    dayNumber: 0,
    inMonth: false,
    isToday: false,
    frontierColor: null,
    frontierStartLabel: null,
    frontierShortLabel: null,
    frontierSeasons: [],
    brands: [],
    physicalCount: 0,
    bgaCount: 0,
    hasEvents: false,
    events: [],
  };
}

/** Builds a Monday-aligned calendar grid for `month`, merging filtered events, brands, and Frontier seasons. */
export function buildCalendarCells(
  payload: EventsStatePayload | null,
  monthDate: Date,
  sourceFilter: SourceFilter,
  today = toIsoDate(new Date()),
  locale = 'fr-FR',
): CalendarCell[] {
  const start = monthStart(monthDate);
  const year = start.getFullYear();
  const month = start.getMonth();
  const firstWeekday = (start.getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const brands = payload?.eventBrands ?? [];
  const showFrontier = sourceFilter !== 'physical';
  const seasons = showFrontier ? (payload?.frontierSeasons ?? []) : [];

  const byDate = new Map<string, CalendarEventItem[]>();
  const appendItem = (item: CalendarEventItem) => {
    const list = byDate.get(item.dateKey) ?? [];
    list.push(item);
    byDate.set(item.dateKey, list);
  };

  if (payload) {
    if (sourceFilter !== 'bga') {
      for (const ev of payload.physical) {
        const dk = eventDateKey(ev.date, ev.start_instant_iso, Boolean(ev.start_has_time));
        if (!dk) continue;
        const matchedBrand = brandsForEvent(ev, brands)[0] ?? null;
        const localTime = formatEventStartLocal(
          ev.start_instant_iso,
          ev.start_has_time,
          locale,
          ev.formattedDate,
          ev.date,
        );
        appendItem({
          id: `p-${ev.id}`,
          name: ev.name,
          dateKey: dk,
          timeLabel: localTime,
          subtitle: ev.location || ev.format,
          url: ev.url,
          source: 'physical',
          startInstantIso: ev.start_instant_iso ?? null,
          startHasTime: Boolean(ev.start_has_time),
          formattedDate: ev.formattedDate,
          location: ev.location,
          format: ev.format,
          players: ev.players,
          distance: ev.distance,
          series: '',
          deckFormat: '',
          gameMode: '',
          gamePace: '',
          maxPlayers: null,
          allowUndo: null,
          gameDuration: null,
          progress: null,
          status: '',
          frontierColor: null,
          brandLogoUrl: matchedBrand?.logo_url ?? null,
          brandName: matchedBrand?.name ?? null,
        });
      }
    }
    if (sourceFilter !== 'physical') {
      for (const ev of payload.bga) {
        const dk = eventDateKey(ev.date, ev.start_instant_iso, Boolean(ev.start_has_time));
        if (!dk) continue;
        const matchedBrand = brandsForEvent(ev, brands)[0] ?? null;
        const localTime = formatEventStartLocal(
          ev.start_instant_iso,
          ev.start_has_time,
          locale,
          ev.date,
          ev.date,
        );
        const daySeasons = seasonsForDate(dk, seasons);
        const bgaFrontierColor =
          ev.frontierColor || (isFrontierDeckFormat(ev.deck_format) ? (daySeasons[0]?.color ?? null) : null);
        appendItem({
          id: `b-${String(ev.id)}`,
          name: ev.name,
          dateKey: dk,
          timeLabel: localTime || ev.game_pace || ev.format,
          subtitle: ev.deck_format || ev.series,
          url: ev.url,
          source: 'bga',
          startInstantIso: ev.start_instant_iso ?? null,
          startHasTime: Boolean(ev.start_has_time),
          formattedDate: localTime,
          location: '',
          format: ev.format,
          players: '',
          distance: null,
          series: ev.series,
          deckFormat: ev.deck_format,
          gameMode: ev.game_mode,
          gamePace: ev.game_pace,
          maxPlayers: ev.max_players,
          allowUndo: ev.allow_undo ?? null,
          gameDuration: ev.game_duration ?? null,
          progress: ev.progress ?? null,
          status: ev.status ?? '',
          frontierColor: bgaFrontierColor,
          brandLogoUrl: matchedBrand?.logo_url ?? null,
          brandName: matchedBrand?.name ?? null,
        });
      }
    }
  }

  const weekdayFills = weekdayFillsForMonth(byDate, brands, year, month);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push(blankCell(`blank-pre-${i}`));
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = toIsoDate(new Date(year, month, d));
    const daySeasons = showFrontier ? seasonsForDate(dateKey, seasons) : [];
    const startingSeason =
      daySeasons.find(
        (s) => s.start_date === dateKey || (d === 1 && dateKey >= s.start_date && dateKey <= s.end_date),
      ) ?? null;
    const primarySeason = startingSeason ?? daySeasons[0] ?? null;
    const cellEvents = byDate.get(dateKey) ?? [];
    const cellBrands = dayMatchingBrands(cellEvents, dateKey, sourceFilter, brands, weekdayFills);
    let physical = 0;
    let bga = 0;
    for (const ev of cellEvents) {
      if (ev.source === 'physical') physical++;
      else bga++;
    }
    const startLabel = startingSeason ? startingSeason.name : null;
    cells.push({
      dateKey,
      dayNumber: d,
      inMonth: true,
      isToday: dateKey === today,
      frontierColor: primarySeason?.color ?? null,
      frontierStartLabel: startLabel,
      frontierShortLabel: startLabel ? frontierShortLabel(startLabel) : null,
      frontierSeasons: daySeasons,
      brands: cellBrands,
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
