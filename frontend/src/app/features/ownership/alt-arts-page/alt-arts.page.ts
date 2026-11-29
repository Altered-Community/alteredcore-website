import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardImageUrl } from '../../../core/card-art';
import { contentLocale } from '../../../core/locale';
import { AcButton } from '../../../ui/buttons';
import { AcCheckbox } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

interface AltArtFamily {
  familyId: number;
  faction: string;
  rarity: string;
  cardType?: string;
  name?: string;
  reference?: string;
}

interface AltArtOption {
  reference: string;
  ownedQuantity: number | null;
}

interface AltArtSlot {
  slotIndex: number;
  reference: string;
}

interface AltArtOptionsData {
  options: AltArtOption[];
  slots: AltArtSlot[];
}

interface AltArtSearchResponse {
  families?: AltArtFamily[];
  options?: Record<string, AltArtOptionsData>;
  hasMore?: boolean;
}

@Component({
  selector: 'app-alt-arts-page',
  imports: [RouterLink, AcButton, AcCheckbox, AcIcon, OwnershipSubnav],
  host: {
    '(document:keydown.escape)': 'closeZoom()',
  },
  templateUrl: './alt-arts.page.html',
  styleUrl: './alt-arts.page.scss',
})
export class AltArtsPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);
  private searchToken = 0;
  private readonly pickSeq = new Map<string, number>();
  private lastFocusedBeforeZoom: HTMLElement | null = null;

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.bootstrap.flags().ownershipActive);

  protected readonly nameQuery = signal('');
  protected readonly hideNonChoices = signal(true);
  protected readonly loading = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly hasMore = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly familyErrors = signal<Record<string, string>>({});
  protected readonly families = signal<AltArtFamily[]>([]);
  protected readonly optionsMap = signal<Record<string, AltArtOptionsData>>({});
  protected readonly zoomRef = signal<string | null>(null);
  protected readonly zoomName = computed(() => {
    const ref = this.zoomRef();
    if (!ref) return '';
    return this.families().find((f) => f.reference === ref)?.name ?? '';
  });

  protected readonly searchPh = $localize`:@@altArts.searchPh:Rechercher par nom…`;
  protected readonly hideLabel = $localize`:@@altArts.hideNonChoices:Masquer les non-choix`;
  protected readonly tokenSelectedLabel = $localize`:@@altArts.tokenSelected:Choisie`;
  protected readonly tokenSelectLabel = $localize`:@@altArts.tokenSelect:Choisir`;
  protected readonly closeZoomLabel = $localize`:@@common.close:Fermer`;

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
      let hp = new HttpParams()
        .set('locale', contentLocale())
        .set('hideNonChoices', this.hideNonChoices() ? 'true' : 'false')
        .set('skip', append ? String(this.families().length) : '0');
      const q = this.nameQuery().trim();
      if (q) hp = hp.set('name', q);
      const res = await firstValueFrom(this.http.get<AltArtSearchResponse>(this.bootstrap.siteUrl('/api/ownership/alt-art-search'), { params: hp }));
      if (token !== this.searchToken) return;
      const nextFams = res.families ?? [];
      const sortedOptions: Record<string, AltArtOptionsData> = {};
      for (const [key, val] of Object.entries(res.options ?? {})) {
        sortedOptions[key] = {
          options: val.options,
          slots: [...val.slots].sort((a, b) => a.slotIndex - b.slotIndex),
        };
      }
      if (append) {
        this.families.update((prev) => [...prev, ...nextFams]);
        this.optionsMap.update((prev) => ({ ...prev, ...sortedOptions }));
      } else {
        this.families.set(nextFams);
        this.optionsMap.set(sortedOptions);
      }
      this.hasMore.set(!!res.hasMore);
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

  protected keyOf(f: AltArtFamily): string {
    return `${f.familyId}:${f.faction}:${f.rarity}`;
  }

  protected dataOf(f: AltArtFamily): AltArtOptionsData | null {
    return this.optionsMap()[this.keyOf(f)] ?? null;
  }

  protected familyErrorOf(f: AltArtFamily): string | null {
    return this.familyErrors()[this.keyOf(f)] ?? null;
  }

  protected imgOf(ref: string): string {
    return cardImageUrl(ref, contentLocale());
  }

  protected isSlotDisabled(optData: AltArtOptionsData, opt: AltArtOption, slot: AltArtSlot): boolean {
    if (slot.reference === opt.reference) return false;
    if (opt.ownedQuantity === null) return false;
    const usedCount = optData.slots.filter((s) => s.reference === opt.reference).length;
    return usedCount >= opt.ownedQuantity;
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

  protected zoomFanLabel(slot: AltArtSlot, optData: AltArtOptionsData): string {
    const idx = optData.options.findIndex((o) => o.reference === slot.reference);
    const n = idx >= 0 ? idx + 1 : 1;
    if (optData.slots.length === 1) {
      return this.zoomIllusLabel(n);
    }
    const slotLabel = this.cardSlotLabel(slot.slotIndex);
    return $localize`:@@altArts.zoomCardIllus:Agrandir ${slotLabel}:slot: : Illustration ${n}:n:`;
  }

  protected openZoom(ref: string): void {
    const active = this.doc.activeElement;
    this.lastFocusedBeforeZoom = active instanceof HTMLElement ? active : null;
    this.zoomRef.set(ref);
    queueMicrotask(() => {
      this.doc.getElementById('alt-arts-zoom-close')?.focus();
    });
  }

  protected closeZoom(): void {
    if (!this.zoomRef()) return;
    this.zoomRef.set(null);
    const prev = this.lastFocusedBeforeZoom;
    this.lastFocusedBeforeZoom = null;
    queueMicrotask(() => {
      if (prev && prev.isConnected) prev.focus();
    });
  }

  protected async pickSlot(f: AltArtFamily, slotIndex: number, reference: string): Promise<void> {
    const k = this.keyOf(f);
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
        this.http.post(this.bootstrap.siteUrl('/api/ownership/alt-art-set-preference'), {
          familyId: f.familyId,
          faction: f.faction,
          rarity: f.rarity,
          slotReferences: nextSlots.map((s) => s.reference),
        }),
      );
    } catch (err: unknown) {
      if (this.pickSeq.get(k) !== seq) return;
      this.optionsMap.update((m) => ({ ...m, [k]: { ...cur, slots: prevSlots } }));
      let msg = $localize`:@@altArts.saveError:Impossible d'enregistrer votre choix.`;
      if (err instanceof HttpErrorResponse && err.status === 409 && Array.isArray(err.error)) {
        const parts = err.error
          .filter(
            (x): x is { reference: string; requested: number; owned: number } =>
              !!x && typeof x === 'object' && typeof x.reference === 'string',
          )
          .map((x) => `${x.reference} (${x.requested}/${x.owned})`);
        if (parts.length > 0) msg = `${msg} ${parts.join(', ')}`;
      }
      this.familyErrors.update((errs) => ({ ...errs, [k]: msg }));
    }
  }
}
