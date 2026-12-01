import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardImageUrl } from '../../shared/domain/card-art';
import { OwnershipApiService, type BoosterItem, type OpenedCard } from '../../shared/domain/ownership-api.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

@Component({
  selector: 'app-boosters-page',
  imports: [AcButton, AcFeatureLink, AcIcon, OwnershipSubnav],
  templateUrl: './boosters.page.html',
  styleUrl: './boosters.page.scss',
})
export class BoostersPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly ownershipApi = inject(OwnershipApiService);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.bootstrap.flags().ownershipActive);
  protected readonly loading = signal(true);
  protected readonly boosters = signal<BoosterItem[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly openingKey = signal<string | null>(null);
  protected readonly openedCards = signal<OpenedCard[] | null>(null);
  protected readonly brokenImages = signal<ReadonlySet<string>>(new Set());

  protected readonly totalCount = computed(() => this.boosters().reduce((sum, b) => sum + (b.quantity ?? 0), 0));

  ngOnInit(): void {
    if (!this.ownedEnabled() || !this.isLoggedIn()) {
      this.loading.set(false);
      return;
    }
    void this.load();
  }

  protected markImageBroken(key: string): void {
    this.brokenImages.update((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.boosters.set(await firstValueFrom(this.ownershipApi.listBoosters()));
    } catch {
      this.error.set($localize`:@@boosters.loadError:Impossible de charger vos boosters.`);
    } finally {
      this.loading.set(false);
    }
  }

  protected async openBooster(item: BoosterItem): Promise<void> {
    if (this.openingKey() || !this.ownershipApi.baseUrl) return;
    this.openingKey.set(item.boosterTypeKey);
    this.error.set(null);
    this.openedCards.set(null);
    try {
      const cards = await firstValueFrom(this.ownershipApi.openBooster(item.boosterTypeKey, 1));
      this.openedCards.set(cards);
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
