import { DatePipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import {
  brandsForEvent,
  buildCalendarCells,
  formatEventStartLocal,
  monthStart,
  toIsoDate,
  type BgaEvent,
  type CalendarCell,
  type EventBrand,
  type EventsStatePayload,
  type EventsTab,
  type PhysicalEvent,
  type SourceFilter,
} from '../events-calendar';

export type {
  BgaEvent,
  CalendarCell,
  CalendarEventItem,
  EventBrand,
  EventsStatePayload,
  EventsTab,
  FrontierSeason,
  PhysicalEvent,
  SourceFilter,
} from '../events-calendar';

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
  protected readonly currentMonth = signal<Date>(monthStart(new Date()));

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

  protected readonly dateLocale = computed(() => (this.bootstrap.uiLang() === 'fr' ? 'fr-FR' : 'en-US'));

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
    return new Intl.DateTimeFormat(this.dateLocale(), { month: 'long', year: 'numeric' }).format(d);
  });

  protected readonly calendarCells = computed<CalendarCell[]>(() =>
    buildCalendarCells(this.payload(), this.currentMonth(), this.calendarSource(), toIsoDate(new Date()), this.dateLocale()),
  );

  protected readonly selectedCell = computed<CalendarCell | null>(() => {
    const dk = this.selectedDate();
    if (!dk) return null;
    return this.calendarCells().find((c) => c.dateKey === dk) ?? null;
  });

  protected readonly selectedDayEvents = computed(() => this.selectedCell()?.events ?? []);

  protected readonly selectedDayFrontierSeasons = computed(() =>
    this.calendarSource() === 'physical' ? [] : (this.selectedCell()?.frontierSeasons ?? []),
  );

  protected readonly selectedDateFormatted = computed(() => {
    const dk = this.selectedDate();
    if (!dk) return '';
    const [y, m, d] = dk.split('-').map(Number);
    if (!y || !m || !d) return dk;
    return new Intl.DateTimeFormat(this.dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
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

  protected formatPhysicalStart(ev: PhysicalEvent): string {
    return formatEventStartLocal(ev.start_instant_iso, ev.start_has_time, this.dateLocale(), ev.formattedDate);
  }

  protected formatBgaStart(b: BgaEvent): string {
    return formatEventStartLocal(b.start_instant_iso, b.start_has_time, this.dateLocale(), b.date);
  }

  protected primaryBrandFor(ev: { name?: string; series?: string; source?: string }): EventBrand | null {
    const brands = this.payload()?.eventBrands ?? [];
    return brandsForEvent(ev, brands)[0] ?? null;
  }

  protected formatProgress(progress: number | null | undefined): string {
    if (progress == null || Number.isNaN(progress)) return '';
    return `${Math.round(progress * 100)}%`;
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
        eventBrands: [],
      });
    } finally {
      this.loading.set(false);
    }
  }
}
