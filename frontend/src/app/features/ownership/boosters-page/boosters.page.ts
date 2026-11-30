import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardImageUrl } from '../../shared/domain/card-art';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

interface BoosterItem {
  boosterTypeKey: string;
  name?: string;
  quantity: number;
  imagePath: string | null;
}

interface OpenedCard {
  reference: string;
  name?: string;
  rarity?: string;
}

@Component({
  selector: 'app-boosters-page',
  imports: [AcButton, AcFeatureLink, AcIcon, OwnershipSubnav],
  templateUrl: './boosters.page.html',
  styleUrl: './boosters.page.scss',
})
export class BoostersPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.bootstrap.flags().ownershipActive);
  protected readonly loading = signal(true);
  protected readonly boosters = signal<BoosterItem[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly openingKey = signal<string | null>(null);
  protected readonly openedCards = signal<OpenedCard[] | null>(null);

  protected readonly totalCount = computed(() => this.boosters().reduce((sum, b) => sum + (b.quantity ?? 0), 0));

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
      const list = await firstValueFrom(this.http.get<BoosterItem[]>(this.bootstrap.siteUrl('/api/ownership/boosters-list')));
      this.boosters.set(Array.isArray(list) ? list : []);
    } catch {
      this.error.set($localize`:@@boosters.loadError:Impossible de charger vos boosters.`);
    } finally {
      this.loading.set(false);
    }
  }

  protected async openBooster(item: BoosterItem): Promise<void> {
    if (this.openingKey()) return;
    this.openingKey.set(item.boosterTypeKey);
    this.error.set(null);
    this.openedCards.set(null);
    try {
      const cards = await firstValueFrom(
        this.http.post<OpenedCard[]>(this.bootstrap.siteUrl('/api/ownership/boosters-open'), {
          boosterTypeKey: item.boosterTypeKey,
          quantity: 1,
          locale: cardLocale(),
        }),
      );
      this.openedCards.set(Array.isArray(cards) ? cards : []);
      this.boosters.update((prev) =>
        prev
          .map((b) => (b.boosterTypeKey === item.boosterTypeKey ? { ...b, quantity: Math.max(0, b.quantity - 1) } : b))
          .filter((b) => b.quantity > 0),
      );
    } catch {
      this.error.set($localize`:@@boosters.openError:Impossible d'ouvrir ce booster.`);
    } finally {
      this.openingKey.set(null);
    }
  }

  protected cardImg(ref: string): string {
    return cardImageUrl(ref, cardLocale());
  }

  protected closeOpened(): void {
    this.openedCards.set(null);
  }
}
