import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChildren } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcSelect, type AcOption } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import {
  brandsForEvent,
  buildCalendarCells,
  cachedDateTimeFormat,
  formatEventStartLocal,
  monthStart,
  safeFormatDate,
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

const LOCALE_MAP: Record<string, string> = {
  fr: 'fr-FR',
  en: 'en-US',
  de: 'de-DE',
  es: 'es-ES',
  it: 'it-IT',
};

const TAB_ORDER: readonly EventsTab[] = ['calendar', 'physical', 'bga'];

@Component({
  selector: 'app-events-page',
  imports: [FormsModule, AcButton, AcIconButton, AcIcon, AcSelect],
  templateUrl: './events.page.html',
  styleUrl: './events.page.scss',
})
export class EventsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>('tabBtn');
  private fetchSeq = 0;

  protected readonly loading = signal(true);
  protected readonly searching = signal(false);
  protected readonly geoBusy = signal(false);
  protected readonly payload = signal<EventsStatePayload | null>(null);
  protected readonly searchError = signal(false);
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
  protected readonly radiusSelectOptions: AcOption[] = this.radiusOptions.map((r) => ({ value: String(r), label: `${r} km` }));
  protected readonly radiusStr = computed(() => String(this.radius()));

  protected readonly bgaFormatOptions = computed<AcOption[]>(() => [
    { value: '', label: $localize`:@@events.filterAllOption:Tous` },
    ...(this.payload()?.bgaFilterOpts.formats ?? []).map((opt) => ({ value: opt, label: opt })),
  ]);
  protected readonly bgaDeckOptions = computed<AcOption[]>(() => [
    { value: '', label: $localize`:@@events.filterAllOptDeck:Tous` },
    ...(this.payload()?.bgaFilterOpts.decks ?? []).map((opt) => ({ value: opt, label: opt })),
  ]);
  protected readonly bgaPaceOptions = computed<AcOption[]>(() => [
    { value: '', label: $localize`:@@events.filterAllOptPace:Tous` },
    ...(this.payload()?.bgaFilterOpts.paces ?? []).map((opt) => ({ value: opt, label: opt })),
  ]);

  protected onRadiusChange(value: string): void {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) this.radius.set(n);
  }

  protected readonly dateLocale = computed(() => {
    const lang = (this.bootstrap.uiLang() || '').trim().toLowerCase().replace(/_/g, '-');
    return LOCALE_MAP[lang] ?? (lang || 'en-US');
  });

  protected readonly bgaExportedAtFormatted = computed(() => {
    const raw = this.payload()?.bgaExportedAt;
    if (!raw) return '';
    return safeFormatDate(this.dateLocale(), { dateStyle: 'short', timeStyle: 'short' }, new Date(raw), raw);
  });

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

  protected readonly calendarMonthLabel = computed(() =>
    safeFormatDate(this.dateLocale(), { month: 'long', year: 'numeric' }, this.currentMonth(), ''),
  );

  protected readonly calendarCells = computed<CalendarCell[]>(() =>
    buildCalendarCells(this.payload(), this.currentMonth(), this.calendarSource(), toIsoDate(new Date()), this.dateLocale()),
  );

  protected readonly calendarCellViews = computed(() =>
    this.calendarCells().map((cell) => ({ cell, ariaLabel: this.dayCellAriaLabel(cell) })),
  );

  protected readonly physicalEventViews = computed(() => {
    const p = this.payload();
    if (!p) return [];
    const brands = p.eventBrands ?? [];
    const locale = this.dateLocale();
    return p.physical.map((ev) => ({
      ev,
      brand: brandsForEvent(ev, brands)[0] ?? null,
      startLabel: formatEventStartLocal(ev.start_instant_iso, ev.start_has_time, locale, ev.formattedDate, ev.date),
    }));
  });

  protected readonly bgaEventViews = computed(() => {
    const p = this.payload();
    if (!p) return [];
    const brands = p.eventBrands ?? [];
    const locale = this.dateLocale();
    return this.filteredBga().map((b) => ({
      b,
      brand: brandsForEvent(b, brands)[0] ?? null,
      startLabel: formatEventStartLocal(b.start_instant_iso, b.start_has_time, locale, b.date, b.date),
    }));
  });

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
    return safeFormatDate(
      this.dateLocale(),
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
      new Date(y, m - 1, d),
      dk,
    );
  });

  protected readonly weekdayLabels = computed(() => {
    const fmt = cachedDateTimeFormat(this.dateLocale(), { weekday: 'short', timeZone: 'UTC' });
    // 2024-01-01 is a Monday; iterate Mon..Sun in UTC.
    return Array.from({ length: 7 }, (_, i) => {
      const label = fmt.format(new Date(Date.UTC(2024, 0, 1 + i))).replace(/\.$/, '');
      return label ? label.charAt(0).toUpperCase() + label.slice(1) : '';
    });
  });

  protected readonly geoAriaLabel = $localize`:@@events.geoAria:Utiliser ma position`;
  protected readonly resetSearchLabel = $localize`:@@events.resetSearch:Réinitialiser`;
  protected readonly prevMonthLabel = $localize`:@@events.prevMonth:Mois précédent`;
  protected readonly nextMonthLabel = $localize`:@@events.nextMonth:Mois suivant`;
  private readonly sourcePhysicalLabel = $localize`:@@events.sourcePhysical:Physique`;
  private readonly sourceBgaLabel = $localize`:@@events.sourceBga:En ligne`;

  ngOnInit(): void {
    void this.fetchState();
  }

  protected formatPhysicalStart(ev: PhysicalEvent): string {
    return formatEventStartLocal(ev.start_instant_iso, ev.start_has_time, this.dateLocale(), ev.formattedDate, ev.date);
  }

  protected formatBgaStart(b: BgaEvent): string {
    return formatEventStartLocal(b.start_instant_iso, b.start_has_time, this.dateLocale(), b.date, b.date);
  }

  protected dayCellAriaLabel(cell: CalendarCell): string {
    const [y, m, d] = cell.dateKey.split('-').map(Number);
    const dateLabel =
      y && m && d
        ? safeFormatDate(
            this.dateLocale(),
            {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            },
            new Date(Date.UTC(y, m - 1, d)),
            cell.dateKey,
          )
        : cell.dateKey;
    const parts: string[] = [dateLabel];
    if (cell.physicalCount > 0) parts.push(`${cell.physicalCount} ${this.sourcePhysicalLabel}`);
    if (cell.bgaCount > 0) parts.push(`${cell.bgaCount} ${this.sourceBgaLabel}`);
    if (cell.frontierStartLabel) parts.push(cell.frontierStartLabel);
    return parts.join(', ');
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

  protected onTabKeydown(event: KeyboardEvent, index: number): void {
    const len = TAB_ORDER.length;
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % len;
    else if (event.key === 'ArrowLeft') next = (index - 1 + len) % len;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = len - 1;
    if (next < 0) return;
    event.preventDefault();
    this.setTab(TAB_ORDER[next]);
    this.tabButtons()[next]?.nativeElement.focus();
  }

  protected retryFetch(): void {
    void this.fetchState(this.payload()?.isSearch ?? false);
  }

  protected shiftMonth(delta: number): void {
    const cur = this.currentMonth();
    this.selectedDate.set(null);
    this.currentMonth.set(new Date(cur.getFullYear(), cur.getMonth() + delta, 1));
  }

  protected async searchPhysical(): Promise<void> {
    const tabBefore = this.activeTab();
    const applied = await this.fetchState(true);
    if (applied && !this.destroyRef.destroyed && this.activeTab() === tabBefore) {
      this.activeTab.set('physical');
    }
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
    if (this.geoBusy() || this.destroyRef.destroyed) return;
    this.geoError.set('');
    if (!navigator.geolocation) {
      this.geoError.set($localize`:@@events.geoUnsupported:La géolocalisation n’est pas prise en charge par ce navigateur.`);
      return;
    }
    this.geoBusy.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (this.destroyRef.destroyed) return;
        this.geoBusy.set(false);
        const lat = Math.round(pos.coords.latitude * 1000) / 1000;
        const lon = Math.round(pos.coords.longitude * 1000) / 1000;
        this.coords.set({ lat, lon });
        this.city.set(`${lat.toFixed(3)}, ${lon.toFixed(3)}`);
        void this.searchPhysical();
      },
      () => {
        if (this.destroyRef.destroyed) return;
        this.geoBusy.set(false);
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

  private async fetchState(withFilters = false): Promise<boolean> {
    const seq = ++this.fetchSeq;
    const isInitial = this.payload() === null;
    if (isInitial) this.loading.set(true);
    else this.searching.set(true);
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
      if (this.destroyRef.destroyed || seq !== this.fetchSeq) return false;
      this.searchError.set(false);
      this.payload.set(data);
      return true;
    } catch {
      if (this.destroyRef.destroyed || seq !== this.fetchSeq) return false;
      if (this.payload() !== null && withFilters) {
        this.searchError.set(true);
        return false;
      }
      this.searchError.set(false);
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
      return false;
    } finally {
      if (!this.destroyRef.destroyed && seq === this.fetchSeq) {
        this.loading.set(false);
        this.searching.set(false);
      }
    }
  }
}
