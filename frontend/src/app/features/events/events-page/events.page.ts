import { DatePipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

interface PhysicalEvent {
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

interface BgaEvent {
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

interface FrontierSeason {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  color: string;
}

interface EventsStatePayload {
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

type EventsTab = 'calendar' | 'physical' | 'bga';
type SourceFilter = 'all' | 'physical' | 'bga';

interface CalendarEventItem {
  id: string;
  name: string;
  dateKey: string;
  timeLabel: string;
  subtitle: string;
  url: string;
  source: 'physical' | 'bga';
}

interface CalendarCell {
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

@Component({
  selector: 'app-events-page',
  imports: [FormsModule, DatePipe, AcButton, AcIconButton, AcIcon],
  templateUrl: './events.page.html',
  styleUrl: './events.page.scss',
})
export class EventsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly loading = signal(true);
  protected readonly payload = signal<EventsStatePayload | null>(null);
  protected readonly activeTab = signal<EventsTab>('calendar');
  protected readonly calendarSource = signal<SourceFilter>('all');
  protected readonly selectedDate = signal<string | null>(null);
  protected readonly currentMonth = signal<Date>(this.monthStart(new Date()));

  protected readonly city = signal('');
  protected readonly radius = signal(50);
  protected readonly dateFrom = signal('');
  protected readonly dateTo = signal('');
  protected readonly coords = signal<{ lat: number; lon: number } | null>(null);
  protected readonly geoError = signal('');

  protected readonly bgaFormat = signal('');
  protected readonly bgaDeck = signal('');
  protected readonly bgaPace = signal('');

  protected readonly radiusOptions = [10, 25, 50, 100, 200, 500];

  protected readonly physicalCount = computed(() => this.payload()?.physical.length ?? 0);
  protected readonly bgaCount = computed(() => this.payload()?.bga.length ?? 0);
  protected readonly unifiedCount = computed(() => this.physicalCount() + this.bgaCount());

  protected readonly filteredBga = computed(() => {
    const p = this.payload();
    if (!p) return [];
    const fmt = this.bgaFormat();
    const deck = this.bgaDeck();
    const pace = this.bgaPace();
    return p.bga.filter((b) => (!fmt || b.format === fmt) && (!deck || b.deck_format === deck) && (!pace || b.game_pace === pace));
  });

  protected readonly calendarMonthLabel = computed(() => {
    const d = this.currentMonth();
    const lang = this.bootstrap.uiLang() === 'fr' ? 'fr-FR' : 'en-US';
    return new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(d);
  });

  protected readonly calendarCells = computed<CalendarCell[]>(() => {
    const p = this.payload();
    const start = this.currentMonth();
    const year = start.getFullYear();
    const month = start.getMonth();
    const firstWeekday = (start.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = this.todayIso();
    const sourceFilter = this.calendarSource();

    const byDate = new Map<string, CalendarEventItem[]>();
    if (p) {
      if (sourceFilter !== 'bga') {
        for (const ev of p.physical) {
          const dk = (ev.date || '').slice(0, 10);
          if (!dk) continue;
          const list = byDate.get(dk) ?? [];
          list.push({
            id: `p-${ev.id}`,
            name: ev.name,
            dateKey: dk,
            timeLabel: ev.formattedDate,
            subtitle: ev.location || ev.format,
            url: ev.url,
            source: 'physical',
          });
          byDate.set(dk, list);
        }
      }
      if (sourceFilter !== 'physical') {
        for (const ev of p.bga) {
          const dk = (ev.date || '').slice(0, 10);
          if (!dk) continue;
          const list = byDate.get(dk) ?? [];
          list.push({
            id: `b-${String(ev.id)}`,
            name: ev.name,
            dateKey: dk,
            timeLabel: ev.game_pace || ev.format,
            subtitle: ev.deck_format || ev.series,
            url: ev.url,
            source: 'bga',
          });
          byDate.set(dk, list);
        }
      }
    }

    const seasons = p?.frontierSeasons ?? [];
    const cells: CalendarCell[] = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({
        dateKey: `blank-pre-${i}`,
        dayNumber: 0,
        inMonth: false,
        isToday: false,
        frontierColor: null,
        frontierStartLabel: null,
        physicalCount: 0,
        bgaCount: 0,
        hasEvents: false,
        events: [],
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const cellDate = new Date(year, month, d);
      const dateKey = this.toIsoDate(cellDate);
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
        cells.push({
          dateKey: `blank-post-${i}`,
          dayNumber: 0,
          inMonth: false,
          isToday: false,
          frontierColor: null,
          frontierStartLabel: null,
          physicalCount: 0,
          bgaCount: 0,
          hasEvents: false,
          events: [],
        });
      }
    }
    return cells;
  });

  protected readonly selectedDayEvents = computed(() => {
    const dk = this.selectedDate();
    if (!dk) return [];
    const match = this.calendarCells().find((c) => c.dateKey === dk);
    return match?.events ?? [];
  });

  protected readonly selectedDateFormatted = computed(() => {
    const dk = this.selectedDate();
    if (!dk) return '';
    const [y, m, d] = dk.split('-').map(Number);
    if (!y || !m || !d) return dk;
    const lang = this.bootstrap.uiLang();
    return new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
      new Date(y, m - 1, d),
    );
  });

  protected readonly weekdayLabels = computed(() =>
    this.bootstrap.uiLang() === 'fr' ? ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  );

  protected readonly geoAriaLabel = $localize`:@@events.geoAria:Utiliser ma position`;
  protected readonly resetSearchLabel = $localize`:@@events.resetSearch:Réinitialiser`;
  protected readonly prevMonthLabel = $localize`:@@events.prevMonth:Mois précédent`;
  protected readonly nextMonthLabel = $localize`:@@events.nextMonth:Mois suivant`;

  ngOnInit(): void {
    void this.fetchState();
  }

  protected setTab(tab: EventsTab): void {
    this.activeTab.set(tab);
  }

  protected shiftMonth(delta: number): void {
    const cur = this.currentMonth();
    this.selectedDate.set(null);
    this.currentMonth.set(new Date(cur.getFullYear(), cur.getMonth() + delta, 1));
  }

  protected async searchPhysical(): Promise<void> {
    await this.fetchState(true);
    this.activeTab.set('physical');
  }

  protected async resetPhysical(): Promise<void> {
    this.city.set('');
    this.radius.set(50);
    this.dateFrom.set('');
    this.dateTo.set('');
    this.coords.set(null);
    this.geoError.set('');
    await this.fetchState(false);
  }

  protected geolocate(): void {
    this.geoError.set('');
    if (!navigator.geolocation) {
      this.geoError.set($localize`:@@events.geoUnsupported:La géolocalisation n’est pas prise en charge par ce navigateur.`);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.coords.set({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        this.city.set(`${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}`);
        void this.searchPhysical();
      },
      () => {
        this.geoError.set($localize`:@@events.geoError:Impossible de récupérer votre position.`);
      },
      { timeout: 8000 },
    );
  }

  protected resetBgaFilters(): void {
    this.bgaFormat.set('');
    this.bgaDeck.set('');
    this.bgaPace.set('');
  }

  private async fetchState(withFilters = false): Promise<void> {
    this.loading.set(true);
    let params = new HttpParams();
    if (withFilters) {
      const c = this.city().trim();
      const ll = this.coords();
      if (ll) {
        params = params.set('lat', String(ll.lat)).set('lon', String(ll.lon)).set('radius', String(this.radius()));
      } else if (c) {
        params = params.set('city', c).set('radius', String(this.radius()));
      }
      if (this.dateFrom()) params = params.set('dateFrom', this.dateFrom());
      if (this.dateTo()) params = params.set('dateTo', this.dateTo());
    }
    try {
      const data = await firstValueFrom(
        this.http.get<EventsStatePayload>(this.bootstrap.siteUrl('/api/events/state'), { params }),
      );
      this.payload.set(data);
    } catch {
      this.payload.set({
        error: true,
        isSearch: withFilters,
        totalResults: 0,
        physical: [],
        bga: [],
        bgaExportedAt: null,
        bgaFilterOpts: { formats: [], decks: [], paces: [] },
        bgaListUrl: 'https://boardgamearena.com/tournamentlist?gamecateg=3&game=1909',
        frontierSeasons: [],
        frontierLogoUrl: '',
      });
    } finally {
      this.loading.set(false);
    }
  }

  private monthStart(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }

  private todayIso(): string {
    return this.toIsoDate(new Date());
  }

  private toIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}
