import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthSession } from '../../../core/auth/auth.service';
import { DeckStore } from '../../shared/domain/deck-store';
import { MAX_DECK_NAME_LENGTH } from '../../shared/domain/models';
import { AcButton } from '../../../ui/buttons';
import { AcInput } from '../../../ui/fields';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';

export { MAX_DECK_NAME_LENGTH };

/** Clamps a pre-filled duplicate name to `MAX_DECK_NAME_LENGTH`, keeping its suffix (` (copie)`) when possible. */
export function clampDuplicateName(baseName: string, suggested: string): string {
  if (suggested.length <= MAX_DECK_NAME_LENGTH) return suggested;
  const base = baseName || 'Deck';
  if (suggested.startsWith(base)) {
    const suffix = suggested.slice(base.length);
    if (suffix.length < MAX_DECK_NAME_LENGTH) {
      return `${base.slice(0, MAX_DECK_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`;
    }
  }
  return suggested.slice(0, MAX_DECK_NAME_LENGTH);
}

/**
 * « Dupliquer le deck »: name of the copy, pre-filled « <nom> (copie) ». Signed in, the copy is a
 * private deck of the account; as a guest, a deck of this browser. Closes with the copy's id.
 */
@Component({
  selector: 'app-duplicate-deck',
  imports: [AcButton, AcInput],
  host: { class: 'ac-overlay-content' },
  templateUrl: './duplicate-deck.overlay.html',
  styleUrl: './duplicate-deck.overlay.scss',
})
export class DuplicateDeckOverlay {
  protected readonly ref = inject<AcOverlayRef<string>>(AcOverlayRef);
  protected readonly bp = inject(AcBreakpointService);
  protected readonly auth = inject(AuthSession);
  private readonly deck = inject(DeckStore);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly maxNameLength = MAX_DECK_NAME_LENGTH;
  protected readonly name = signal(clampDuplicateName(this.deck.name(), this.deck.duplicateName()));
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    this.ref.closeGuard.set(() => !this.busy());
  }

  protected onNameChange(value: string): void {
    this.name.set(value.slice(0, MAX_DECK_NAME_LENGTH));
  }

  submit(): void {
    if (this.busy()) return;
    const name = this.name().trim().slice(0, MAX_DECK_NAME_LENGTH);
    if (!name) {
      this.error.set($localize`:@@deck.duplicate.nameRequired:Nom requis.`);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.deck
      .duplicate(name)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (id) => this.ref.close(id),
        error: (err: Error) => {
          this.busy.set(false);
          this.error.set(err.message);
        },
      });
  }
}

export function openDuplicateDeck(overlay: AcOverlayService): AcOverlayRef<string> {
  return overlay.open<DuplicateDeckOverlay, string>(DuplicateDeckOverlay, {
    title: $localize`:@@deck.duplicate.title:Dupliquer le deck`,
    width: 440,
  });
}
