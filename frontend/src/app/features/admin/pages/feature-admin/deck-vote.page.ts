import { Component, computed, inject, signal } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminDeckVoteDeck, AdminDeckVoteResponse } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminFeatureInactiveBanner, AdminPageHeader } from '../../ui';

const SAFE_HTTP_URL_RE = /^https?:\/\//i;
const DATETIME_LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

@Component({
  selector: 'app-admin-deck-vote-page',
  imports: [AcButton, AcIcon, AcTextValue, AdminFeatureInactiveBanner, AdminPageHeader],
  templateUrl: './deck-vote.page.html',
  styleUrl: './deck-vote.page.scss',
})
export class AdminDeckVotePage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private readonly savedWindow = signal<{ opensAt: string; closesAt: string } | null>(null);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly featureActive = signal(true);

  protected readonly state = signal<string>('before');
  protected readonly opensAt = signal('');
  protected readonly closesAt = signal('');
  protected readonly voters = signal(0);
  protected readonly factions = signal<AdminDeckVoteResponse['factions']>([]);

  protected readonly windowError = signal<string | null>(null);
  protected readonly savingWindow = signal(false);
  protected readonly refreshing = signal(false);
  protected readonly togglingDeckId = signal<string | null>(null);

  protected readonly canEdit = computed(() => this.session.canEdit('deck-vote'));
  protected readonly isDirty = computed(() => {
    const saved = this.savedWindow();
    return (
      !this.loading() &&
      this.canEdit() &&
      saved !== null &&
      (this.opensAt() !== saved.opensAt || this.closesAt() !== saved.closesAt)
    );
  });
  protected readonly publicVoteUrl = this.bootstrap.siteUrl('/pages/deck-vote');
  protected readonly votersSummary = computed(() => {
    const count = this.voters();
    return $localize`:@@admin.deckVote.votersSummary:${count}:count: votant(s) ayant classé au moins un deck`;
  });

  protected readonly pageTitle = $localize`:@@admin.deckVote.title:Vote du concours de decks`;
  protected readonly featureName = $localize`:@@admin.deckVote.featureName:Vote de decks`;
  protected readonly removeLabel = $localize`:@@admin.deckVote.btnRemove:Retirer`;
  protected readonly restoreLabel = $localize`:@@admin.deckVote.btnRestore:Rétablir`;

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  protected async load(silent = false): Promise<void> {
    if (!silent) {
      this.loading.set(true);
      this.loadError.set(null);
      this.savedWindow.set(null);
    }
    try {
      const res = await this.api.getDeckVote();
      this.featureActive.set(res.featureActive);
      this.state.set(res.state);
      this.opensAt.set(res.opensAt);
      this.closesAt.set(res.closesAt);
      this.savedWindow.set({ opensAt: res.opensAt, closesAt: res.closesAt });
      this.voters.set(res.voters);
      this.factions.set(res.factions);
    } catch (err: unknown) {
      const msg = extractApiError(
        err,
        $localize`:@@admin.deckVote.loadError:Impossible de charger les résultats du vote de decks.`,
      );
      if (silent) {
        this.session.notify(msg, 'danger');
      } else {
        this.loadError.set(msg);
      }
    } finally {
      if (!silent) {
        this.loading.set(false);
      }
    }
  }

  protected onOpensAtInput(event: Event): void {
    this.opensAt.set((event.target as HTMLInputElement).value);
    this.windowError.set(null);
  }

  protected onClosesAtInput(event: Event): void {
    this.closesAt.set((event.target as HTMLInputElement).value);
    this.windowError.set(null);
  }

  protected async saveWindow(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.savingWindow()) return;

    const opens = this.opensAt().trim();
    const closes = this.closesAt().trim();

    if ((opens !== '' && !DATETIME_LOCAL_RE.test(opens)) || (closes !== '' && !DATETIME_LOCAL_RE.test(closes))) {
      this.windowError.set($localize`:@@admin.deckVote.errInvalidDate:Format de date invalide.`);
      return;
    }
    if (opens !== '' && closes !== '' && opens > closes) {
      this.windowError.set(
        $localize`:@@admin.deckVote.errWindowOrder:La date d’ouverture doit être antérieure ou égale à la date de clôture.`,
      );
      return;
    }

    this.savingWindow.set(true);
    this.windowError.set(null);
    try {
      const res = await this.api.saveDeckVoteWindow(opens, closes);
      this.state.set(res.state);
      this.opensAt.set(res.opensAt);
      this.closesAt.set(res.closesAt);
      this.savedWindow.set({ opensAt: res.opensAt, closesAt: res.closesAt });
      this.session.notify(
        $localize`:@@admin.deckVote.windowSaved:Fenêtre de vote enregistrée (heure de Paris).`,
      );
    } catch (err: unknown) {
      this.windowError.set(
        extractApiError(
          err,
          $localize`:@@admin.deckVote.windowSaveError:Impossible d’enregistrer la fenêtre de vote.`,
        ),
      );
    } finally {
      this.savingWindow.set(false);
    }
  }

  protected async refreshDecks(): Promise<void> {
    if (!this.canEdit() || this.refreshing()) return;
    this.refreshing.set(true);
    try {
      const res = await this.api.refreshDeckVoteDecks();
      const refreshed = res.refreshed;
      const total = res.total;
      const tone = refreshed === total ? 'success' : 'warning';
      this.session.notify(
        $localize`:@@admin.deckVote.decksRefreshed:Decklists actualisées : ${refreshed}:refreshed: sur ${total}:total:.`,
        tone,
      );
      await this.load(true);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.deckVote.refreshError:Impossible d’actualiser les decklists.`,
        ),
        'danger',
      );
    } finally {
      this.refreshing.set(false);
    }
  }

  protected async toggleDeck(deck: AdminDeckVoteDeck): Promise<void> {
    if (!this.canEdit() || this.togglingDeckId() !== null) return;
    this.togglingDeckId.set(deck.id);
    try {
      const res = await this.api.toggleDeckVoteDeck(deck.id);
      this.session.notify(
        res.active
          ? $localize`:@@admin.deckVote.deckRestored:Deck rétabli dans le vote.`
          : $localize`:@@admin.deckVote.deckRemoved:Deck retiré du vote.`,
      );
      await this.load(true);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.deckVote.toggleError:Impossible de modifier le statut du deck.`,
        ),
        'danger',
      );
    } finally {
      this.togglingDeckId.set(null);
    }
  }

  protected isSafeDeckUrl(url: string): boolean {
    return SAFE_HTTP_URL_RE.test(url.trim());
  }

  protected formatMean(mean: number | null): string {
    return mean !== null ? mean.toFixed(2) : '–';
  }

  protected formatShare(share: number | null): string {
    return share !== null ? `${(share * 100).toFixed(1)} %` : '–';
  }
}
