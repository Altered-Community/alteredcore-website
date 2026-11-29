import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { canRank } from '../../shared/domain/alt-art-defaults';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardImageUrl } from '../../shared/domain/card-art';
import { cardLocale } from '../../../core/i18n/locale.service';
import {
  OwnershipApiService,
  familyKey,
  formatAltArtConflict,
  type AltArtFamily,
  type AltArtOptions,
} from '../../shared/domain/ownership-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcCheckbox } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

@Component({
  selector: 'app-alt-arts-page',
  imports: [AcButton, AcCheckbox, AcIcon, OwnershipSubnav],
  templateUrl: './alt-arts.page.html',
  styleUrl: './alt-arts.page.scss',
})
export class AltArtsPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly ownership = inject(OwnershipApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);
  private searchToken = 0;
  private readonly pickSeq = new Map<string, number>();

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.bootstrap.flags().ownershipActive);
  protected readonly familyKey = familyKey;

  protected readonly nameQuery = signal('');
  protected readonly hideNonChoices = signal(true);
  protected readonly loading = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly hasMore = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly familyErrors = signal<Record<string, string>>({});
  protected readonly families = signal<AltArtFamily[]>([]);
  protected readonly optionsMap = signal<Record<string, AltArtOptions>>({});

  protected readonly searchPh = $localize`:@@altArts.searchPh:Rechercher par nom…`;
  protected readonly hideLabel = $localize`:@@altArts.hideNonChoices:Masquer les non-choix`;
  protected readonly tokenSelectedLabel = $localize`:@@altArts.tokenSelected:Choisie`;
  protected readonly tokenSelectLabel = $localize`:@@altArts.tokenSelect:Choisir`;

  ngOnInit(): void {
    if (!this.ownedEnabled() || !this.isLoggedIn()) return;
    void this.search(false);
  }

  protected onNameInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.nameQuery.set(el.value);
  }

  protected onHideToggle(next: boolean): void {
    this.hideNonChoices.set(next);
    void this.search(false);
  }

  protected submitSearch(event: Event): void {
    event.preventDefault();
    void this.search(false);
  }

  protected async search(append: boolean): Promise<void> {
    if (append) {
      if (this.loadingMore()) return;
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.error.set(null);
      this.familyErrors.set({});
    }
    const token = ++this.searchToken;
    try {
      const res = await firstValueFrom(
        this.ownership.searchAltArts({
          name: this.nameQuery(),
          hideNonChoices: this.hideNonChoices(),
          skip: append ? this.families().length : 0,
        }),
      );
      if (token !== this.searchToken) return;
      if (append) {
        this.families.update((prev) => [...prev, ...res.families]);
        this.optionsMap.update((prev) => ({ ...prev, ...res.options }));
      } else {
        this.families.set(res.families);
        this.optionsMap.set(res.options);
      }
      this.hasMore.set(res.hasMore);
    } catch {
      if (token === this.searchToken) {
        this.error.set($localize`:@@altArts.loadError:Impossible de charger les illustrations alternatives.`);
      }
    } finally {
      if (token === this.searchToken) {
        this.loading.set(false);
        this.loadingMore.set(false);
      }
    }
  }

  protected dataOf(f: AltArtFamily): AltArtOptions | null {
    return this.optionsMap()[familyKey(f)] ?? null;
  }

  protected familyErrorOf(f: AltArtFamily): string | null {
    return this.familyErrors()[familyKey(f)] ?? null;
  }

  protected imgOf(ref: string): string {
    return cardImageUrl(ref, cardLocale());
  }

  protected isSlotDisabled(
    f: AltArtFamily,
    optData: AltArtOptions,
    opt: AltArtOptions['options'][number],
    slot: AltArtOptions['slots'][number],
  ): boolean {
    if (slot.reference === opt.reference) return false;
    const rank = optData.slots.indexOf(slot);
    if (rank < 0) return false;
    return !canRank(
      { family: f, options: optData },
      optData.slots.map((s) => s.reference),
      rank,
      opt.reference,
    );
  }

  protected groupLabel(illustrationNum: number): string {
    return $localize`:@@altArts.illusGroup:Cartes de Illustration ${illustrationNum}:n:`;
  }

  protected cardSlotLabel(slotIndex: number): string {
    if (slotIndex === 1) return $localize`:@@altArts.card1:1ère carte`;
    if (slotIndex === 2) return $localize`:@@altArts.card2:2ème carte`;
    if (slotIndex === 3) return $localize`:@@altArts.card3:3ème carte`;
    return $localize`:@@altArts.cardN:${slotIndex}:n:ème carte`;
  }

  protected zoomIllusLabel(illustrationNum: number): string {
    return $localize`:@@altArts.zoomIllus:Agrandir Illustration ${illustrationNum}:n:`;
  }

  protected zoomFanLabel(slot: AltArtOptions['slots'][number], optData: AltArtOptions): string {
    const idx = optData.options.findIndex((o) => o.reference === slot.reference);
    const n = idx >= 0 ? idx + 1 : 1;
    if (optData.slots.length === 1) {
      return this.zoomIllusLabel(n);
    }
    const slotLabel = this.cardSlotLabel(slot.slotIndex);
    return $localize`:@@altArts.zoomCardIllus:Agrandir ${slotLabel}:slot: : Illustration ${n}:n:`;
  }

  protected openZoom(ref: string, name?: string): void {
    openCardZoom(this.overlay, { card: { reference: ref, name } });
  }

  protected async pickSlot(f: AltArtFamily, slotIndex: number, reference: string): Promise<void> {
    const k = familyKey(f);
    const cur = this.optionsMap()[k];
    if (!cur) return;
    const currentSlot = cur.slots.find((s) => s.slotIndex === slotIndex);
    if (currentSlot?.reference === reference) return;

    const seq = (this.pickSeq.get(k) ?? 0) + 1;
    this.pickSeq.set(k, seq);
    const prevSlots = cur.slots.map((s) => ({ ...s }));
    const nextSlots = prevSlots
      .map((s) => (s.slotIndex === slotIndex ? { ...s, reference } : s))
      .sort((a, b) => a.slotIndex - b.slotIndex);

    this.familyErrors.update((errs) => {
      const next = { ...errs };
      delete next[k];
      return next;
    });
    this.optionsMap.update((m) => ({ ...m, [k]: { ...cur, slots: nextSlots } }));

    try {
      await firstValueFrom(
        this.ownership.setAltArtPreference(
          f,
          nextSlots.map((s) => s.reference),
        ),
      );
    } catch (err: unknown) {
      if (this.pickSeq.get(k) !== seq) return;
      this.optionsMap.update((m) => ({ ...m, [k]: { ...cur, slots: prevSlots } }));
      const baseMsg = $localize`:@@altArts.saveError:Impossible d'enregistrer votre choix.`;
      const conflict = formatAltArtConflict(err);
      this.familyErrors.update((errs) => ({ ...errs, [k]: conflict ? `${baseMsg} ${conflict}` : baseMsg }));
    }
  }
}
