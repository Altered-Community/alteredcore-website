import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { uiLocale } from '../../../core/i18n';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';
import { HistoryDetailOverlay, type HistoryDetailData } from './history-detail.overlay';

interface HistoryEventSummary {
  id: number;
  name: string;
  type?: string;
  occurredAt?: string;
  createdAt?: string;
  cardCount?: number;
}

@Component({
  selector: 'app-history-page',
  imports: [RouterLink, AcButton, AcIcon, OwnershipSubnav],
  templateUrl: './history.page.html',
  styleUrl: './history.page.scss',
})
export class HistoryPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.bootstrap.flags().ownershipActive);
  protected readonly loading = signal(true);
  protected readonly events = signal<HistoryEventSummary[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly detailLoadingId = signal<number | null>(null);

  ngOnInit(): void {
    if (!this.ownedEnabled() || !this.isLoggedIn()) {
      this.loading.set(false);
      return;
    }
    void this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const hp = new HttpParams().set('locale', uiLocale());
      const res = await firstValueFrom(
        this.http.get<HistoryEventSummary[]>(this.bootstrap.siteUrl('/api/ownership/history-list'), { params: hp }),
      );
      this.events.set(Array.isArray(res) ? res : []);
    } catch {
      this.error.set($localize`:@@history.loadError:Impossible de charger votre historique.`);
    } finally {
      this.loading.set(false);
    }
  }

  protected formatDate(iso: string | undefined): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString(uiLocale());
    } catch {
      return iso;
    }
  }

  protected async openDetail(evt: HistoryEventSummary): Promise<void> {
    if (this.detailLoadingId()) return;
    this.detailLoadingId.set(evt.id);
    try {
      const hp = new HttpParams().set('id', String(evt.id)).set('locale', uiLocale());
      const detail = await firstValueFrom(
        this.http.get<HistoryDetailData>(this.bootstrap.siteUrl('/api/ownership/history-detail'), { params: hp }),
      );
      this.overlay.open(HistoryDetailOverlay, {
        title: detail.name || evt.name,
        width: 560,
        data: detail,
      });
    } catch {
      this.error.set($localize`:@@history.loadError:Impossible de charger votre historique.`);
    } finally {
      this.detailLoadingId.set(null);
    }
  }
}
