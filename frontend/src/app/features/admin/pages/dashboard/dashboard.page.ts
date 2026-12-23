import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { formatShortDate } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminDashboardResponse } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

interface ChartBarVm {
  date: string;
  label: string;
  views: number;
  uniques: number;
  xGroup: number;
  viewsX: number;
  viewsY: number;
  viewsH: number;
  uniquesX: number;
  uniquesY: number;
  uniquesH: number;
  showLabel: boolean;
  labelX: number;
  tooltip: string;
}

interface TopPageVm {
  page: string;
  total: number;
  formattedTotal: string;
  pct: number;
}

const CHART_WIDTH = 720;
const CHART_HEIGHT = 220;
const PAD_LEFT = 44;
const PAD_RIGHT = 12;
const PAD_TOP = 14;
const PAD_BOTTOM = 28;
const PLOT_W = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

function formatNumber(n: number): string {
  return new Intl.NumberFormat().format(n);
}

@Component({
  selector: 'app-admin-dashboard-page',
  imports: [RouterLink, AcButton, AcIcon, AdminPageHeader],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class AdminDashboardPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly previewGroupId = computed(() => this.session.preview()?.activeGroupId ?? null);
  private loadSeq = 0;

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly data = signal<AdminDashboardResponse | null>(null);

  protected readonly pageTitle = $localize`:@@admin.dashboard.title:Tableau de bord`;
  protected readonly chartAriaLabel = $localize`:@@admin.dashboard.chartAria:Graphique des vues et visiteurs par jour sur les 30 derniers jours`;
  protected readonly pendingProjectsQuery = { status: 'pending' };

  protected readonly hasPending = computed(() => {
    const p = this.data()?.pending;
    if (!p) return false;
    return p.news.length > 0 || p.projects.length > 0 || p.builders.length > 0;
  });

  protected readonly usersSub = computed(() => {
    const c = this.data()?.counts;
    if (!c) return '';
    const kc = formatNumber(c.kcUsers);
    const admins = formatNumber(c.adminUsers);
    return $localize`:@@admin.dashboard.usersSub:${kc}:kc: KC · ${admins}:admins: admin`;
  });

  protected readonly chartMax = computed(() => {
    const rows = this.data()?.chart ?? [];
    let max = 0;
    for (const r of rows) {
      if (r.views > max) max = r.views;
      if (r.uniques > max) max = r.uniques;
    }
    return max > 0 ? max : 1;
  });

  protected readonly yTicks = computed(() => {
    const max = this.chartMax();
    const mid = Math.round(max / 2);
    return [
      { value: formatNumber(max), y: PAD_TOP },
      { value: formatNumber(mid), y: PAD_TOP + PLOT_H / 2 },
      { value: '0', y: PAD_TOP + PLOT_H },
    ];
  });

  protected readonly chartBars = computed<ChartBarVm[]>(() => {
    const rows = this.data()?.chart ?? [];
    if (!rows.length) return [];
    const max = this.chartMax();
    const slotW = PLOT_W / rows.length;
    const barGap = 1.5;
    const barW = Math.max(2, Math.min(8, (slotW - 4 - barGap) / 2));
    const pairW = barW * 2 + barGap;
    const labelEvery = Math.max(1, Math.ceil(rows.length / 7));

    return rows.map((row, idx) => {
      const xGroup = PAD_LEFT + idx * slotW;
      const offset = (slotW - pairW) / 2;
      const viewsH = row.views > 0 ? Math.max(2, (row.views / max) * PLOT_H) : 0;
      const uniquesH = row.uniques > 0 ? Math.max(2, (row.uniques / max) * PLOT_H) : 0;
      const viewsFormatted = formatNumber(row.views);
      const uniquesFormatted = formatNumber(row.uniques);
      const label = row.label;

      return {
        date: row.date,
        label,
        views: row.views,
        uniques: row.uniques,
        xGroup,
        viewsX: xGroup + offset,
        viewsY: PAD_TOP + PLOT_H - viewsH,
        viewsH,
        uniquesX: xGroup + offset + barW + barGap,
        uniquesY: PAD_TOP + PLOT_H - uniquesH,
        uniquesH,
        showLabel: idx === 0 || idx === rows.length - 1 || idx % labelEvery === 0,
        labelX: xGroup + slotW / 2,
        tooltip: $localize`:@@admin.dashboard.chartTooltip:${label}:label: — ${viewsFormatted}:views: vues, ${uniquesFormatted}:visitors: visiteurs`,
      };
    });
  });

  protected readonly chartBarWidth = computed(() => {
    const count = this.data()?.chart.length ?? 30;
    const slotW = PLOT_W / Math.max(1, count);
    return Math.max(2, Math.min(8, (slotW - 5.5) / 2));
  });

  protected readonly topPages = computed<TopPageVm[]>(() => {
    const pages = this.data()?.topPages ?? [];
    if (!pages.length) return [];
    let max = 1;
    for (const p of pages) {
      if (p.total > max) max = p.total;
    }
    return pages.map((p) => ({
      page: p.page,
      total: p.total,
      formattedTotal: formatNumber(p.total),
      pct: Math.round((p.total / max) * 100),
    }));
  });

  protected readonly chartViewBox = `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`;
  protected readonly chartPlotLeft = PAD_LEFT;
  protected readonly chartPlotRight = CHART_WIDTH - PAD_RIGHT;
  protected readonly chartLabelY = CHART_HEIGHT - 8;

  constructor() {
    effect(() => {
      this.previewGroupId();
      untracked(() => {
        void this.load();
      });
    });
  }

  protected async load(): Promise<void> {
    const reqId = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getDashboard();
      if (reqId === this.loadSeq) {
        this.data.set(res);
      }
    } catch (err: unknown) {
      if (reqId === this.loadSeq) {
        this.error.set(
          extractApiError(err, $localize`:@@admin.dashboard.loadError:Impossible de charger le tableau de bord.`),
        );
      }
    } finally {
      if (reqId === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected fmtNum(value: number): string {
    return formatNumber(value);
  }

  protected fmtDate(raw: string): string {
    return formatShortDate(raw);
  }
}
