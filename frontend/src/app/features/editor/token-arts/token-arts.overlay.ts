import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { slotPrints } from '../../shared/domain/alt-art-defaults';
import { cardImageUrl } from '../../shared/domain/card-art';
import { DeckStore } from '../../shared/domain/deck-store';
import { OwnershipApiService, familyKey, formatAltArtConflict, type AltArtChoice } from '../../shared/domain/ownership-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcSegmented, type AcSegment } from '../../../ui/fields';
import type { AltArtScope } from '../alt-art-picker/alt-art-picker.overlay';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { notEnoughCopies, printLabel, saveFailed } from '../../shared/domain/alt-art-labels';

/**
 * « Illustrations des jetons »: one illustration a token, « pour ce deck » (the deck's `altArtOverrides.tokens`, saved
 * with it) or « partout » (the player's preference on the ownership service, saved at once). A large preview of the
 * chosen one, then the others.
 */
@Component({
  selector: 'app-token-arts',
  imports: [AcButton, AcSegmented],
  host: { class: 'ac-overlay-content' },
  templateUrl: './token-arts.overlay.html',
  styleUrl: './token-arts.overlay.scss',
})
export class TokenArtsOverlay {
  protected readonly ref = inject(AcOverlayRef);
  private readonly ownership = inject(OwnershipApiService);
  private readonly deck = inject(DeckStore);
  private readonly destroyRef = inject(DestroyRef);
  /** Opened on a deck the player can edit: « Pour ce deck » is offered (and chosen first). */
  protected readonly forDeck = this.deck.editable();
  protected readonly scope = signal<AltArtScope>(this.forDeck ? 'deck' : 'global');
  protected readonly scopes: AcSegment<AltArtScope>[] = [
    { value: 'deck', label: $localize`:@@editor.altArtPicker.scopeDeck:Pour ce deck` },
    { value: 'global', label: $localize`:@@editor.altArtPicker.scopeGlobal:Partout` },
  ];
  protected readonly scopeLabel = $localize`:@@editor.altArtPicker.scope:Appliquer le choix`;
  protected readonly loadError = signal(false);
  /** `undefined` while loading, `[]` when no token has several illustrations (or on an error flagged by `loadError`). */
  private readonly families = toSignal(
    this.ownership.tokenAltArts().pipe(
      catchError(() => {
        this.loadError.set(true);
        return of([]);
      }),
    ),
  );
  /** Illustrations chosen here, by family key (before the service confirms). */
  private readonly chosen = signal<Readonly<Record<string, string>>>({});
  /** A token whose choice was refused, with the reason. */
  protected readonly error = signal<{ key: string; message: string } | null>(null);
  private readonly saving = new Set<string>();

  protected readonly tokens = computed(() => {
    const list = this.families();
    if (!list) return undefined;
    const chosen = this.chosen();
    const forDeck = this.scope() === 'deck';
    return list.map((f, i) => {
      const key = familyKey(f.family);
      const refs = f.options.options.map((o) => o.reference);
      const preference = chosen[key] ?? slotPrints(f)[0] ?? f.options.options[0]?.reference ?? '';
      const own = this.deck.tokenPrintOf(refs);
      const current = forDeck ? (own ?? preference) : preference;
      const rawPrints = f.options.options.map((o, j) => ({
        reference: o.reference,
        src: cardImageUrl(o.reference),
        on: o.reference === current,
        unowned: o.ownedQuantity === 0,
        label: o.ownedQuantity === 0 ? notOwnedLabel(j + 1) : printLabel(j + 1),
      }));
      const activeEnabled = rawPrints.findIndex((p) => p.on && !p.unowned);
      const firstEnabled = rawPrints.findIndex((p) => !p.unowned);
      const tabIndex = activeEnabled !== -1 ? activeEnabled : firstEnabled;
      return {
        key,
        family: f,
        refs,
        ownChoice: forDeck && !!own,
        name: f.name || tokenLabel(i + 1),
        current,
        src: cardImageUrl(current),
        count: availableLabel(f.options.options.length),
        prints: rawPrints.map((p, j) => ({ ...p, tabStop: j === tabIndex })),
      };
    });
  });

  /** « Utiliser mon art par défaut »: this deck follows the player's preference for the token again. */
  protected followDefault(token: { refs: string[] }): void {
    this.deck.setTokenPrint(token.refs, null);
  }

  protected onRadioKey(
    event: KeyboardEvent,
    token: { key: string; family: AltArtChoice; refs: string[]; current: string; prints: readonly { reference: string; unowned: boolean }[] },
    reference: string,
  ): void {
    const enabled = token.prints.filter((p) => !p.unowned);
    if (!enabled.length) return;
    const index = enabled.findIndex((p) => p.reference === reference);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = index === -1 ? 0 : (index + 1) % enabled.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = index <= 0 ? enabled.length - 1 : index - 1;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = enabled.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = enabled[nextIndex];
    this.pick(token, target.reference);
    const group = (event.currentTarget as HTMLElement | null)?.closest('[role="radiogroup"]');
    const targetPos = token.prints.findIndex((p) => p.reference === target.reference);
    group?.querySelectorAll<HTMLButtonElement>('button[role="radio"]')?.[targetPos]?.focus();
  }

  protected pick(token: { key: string; family: AltArtChoice; refs: string[]; current: string }, reference: string): void {
    if (reference === token.current || this.saving.has(token.key)) return;
    if (this.scope() === 'deck') {
      this.deck.setTokenPrint(token.refs, reference);
      return;
    }
    const snapshot = this.chosen();
    const hadPrev = Object.prototype.hasOwnProperty.call(snapshot, token.key);
    const prev = snapshot[token.key];
    const targetDeckId = this.deck.deckId();
    this.chosen.update((map) => ({ ...map, [token.key]: reference }));
    this.error.set(null);
    this.saving.add(token.key);
    this.ownership
      .setAltArtPreference(token.family.family, [reference])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.delete(token.key);
          // « Partout »: this deck follows the new preference too (guarded against switching decks mid-save).
          if (targetDeckId && this.deck.deckId() === targetDeckId && this.deck.tokenPrintOf(token.refs)) {
            this.deck.setTokenPrint(token.refs, null);
          }
        },
        complete: () => this.saving.delete(token.key),
        error: (err: unknown) => {
          this.saving.delete(token.key);
          this.chosen.update((map) => {
            const next = { ...map };
            if (hadPrev) next[token.key] = prev;
            else delete next[token.key];
            return next;
          });
          const conflict = formatAltArtConflict(err);
          const message = conflict
            ? `${notEnoughCopies()} ${conflict}`
            : err instanceof HttpErrorResponse && err.status === 409
              ? notEnoughCopies()
              : saveFailed();
          this.error.set({ key: token.key, message });
        },
      });
  }
}

const tokenLabel = (n: number) => $localize`:@@editor.tokenArts.token:Jeton ${n}:n:`;
const notOwnedLabel = (n: number) => $localize`:@@editor.tokenArts.notOwned:Illustration ${n}:n: (non possédée)`;
const availableLabel = (n: number) =>
  n === 0
    ? $localize`:@@editor.tokenArts.availableZero:0 illustration disponible`
    : n === 1
      ? $localize`:@@editor.tokenArts.availableOne:1 illustration disponible`
      : $localize`:@@editor.tokenArts.available:${n}:n: illustrations disponibles`;

export function openTokenArts(overlay: AcOverlayService): AcOverlayRef<void> {
  return overlay.open<TokenArtsOverlay, void>(TokenArtsOverlay, {
    title: $localize`:@@editor.tokenArts.title:Illustrations des jetons`,
    width: 760,
  });
}
