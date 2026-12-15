import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthSession } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { typeOf } from '../../shared/domain/deck-rules';
import { cardToLine, factionFromReference } from '../../shared/domain/deck-view';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { visibleFormats } from '../../shared/domain/formats';
import { GuestDeckService } from '../../shared/domain/guest-deck.service';
import type { DeckCardLine, DeckFormat, DeckHero } from '../../shared/domain/models';
import { MAX_DECK_NAME_LENGTH, localizedText } from '../../shared/domain/models';
import { AcButton } from '../../../ui/buttons';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcInput, AcSegmented, AcSelect, AcTextValue } from '../../../ui/fields';
import { EquinoxImport } from '../equinox/equinox-import';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';

/** Copies of one card at most, as the Equinox import (`equinox-csv.ts`) and the decks API allow. */
const MAX_QUANTITY = 99;
/** Maximum distinct references accepted in a single text import batch. */
const MAX_IMPORT_ROWS = 500;
/** Maximum unknown references rendered verbatim in the error banner. */
const MAX_UNKNOWN_DISPLAY = 10;

const DECKLIST_LEADING_QTY = /^(\d{1,3})(?:\s*[x×]\s*|\s+)((?:ALT|FAN)_[A-Z0-9_]{1,80})$/i;
const DECKLIST_TRAILING_QTY = /^((?:ALT|FAN)_[A-Z0-9_]{1,80})(?:\s*[x×]\s*|\s+)(\d{1,3})$/i;

/** Parses decklist text and also collects unrecognized non-comment lines so typos are never silently dropped. */
export function parseDecklistDetailed(text: string): {
  rows: { reference: string; quantity: number }[];
  invalidLines: string[];
} {
  const out = new Map<string, number>();
  const invalidLines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const m = DECKLIST_LEADING_QTY.exec(line) ?? DECKLIST_TRAILING_QTY.exec(line);
    if (!m) {
      invalidLines.push(line);
      continue;
    }
    const [qty, ref] = /^\d/.test(m[1]) ? [Number(m[1]), m[2]] : [Number(m[2]), m[1]];
    const key = ref.toUpperCase();
    out.set(key, (out.get(key) ?? 0) + qty);
  }
  const rows = [...out]
    .filter(([, quantity]) => quantity > 0)
    .map(([reference, quantity]) => ({ reference, quantity: Math.min(quantity, MAX_QUANTITY) }));
  return { rows, invalidLines };
}

/** Parses "3 ALT_CORE_B_AX_04_C" / "3xALT_…" / "ALT_… x3" lines into reference → quantity (1 to 99; 0 left out). */
export function parseDecklist(text: string): { reference: string; quantity: number }[] {
  return parseDecklistDetailed(text).rows;
}

export type ImportMode = 'list' | 'equinox';

/** `deckId`: the deck made from a list (account deck when signed in, guest deck otherwise). */
export interface ImportResult {
  deckId?: string;
}

/** Import window: a decklist into an account deck (a guest deck when signed out), or the altered.gg export (Equinox ZIP) into the account. */
@Component({
  selector: 'app-import-deck',
  imports: [AcButton, AcInput, AcSegmented, AcSelect, AcTextValue, EquinoxImport],
  host: { class: 'ac-overlay-content' },
  templateUrl: './import-deck.overlay.html',
  styleUrl: './import-deck.overlay.scss',
})
export class ImportDeckOverlay {
  protected readonly ref = inject<AcOverlayRef<ImportResult, { mode: ImportMode }>>(AcOverlayRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(CardCatalogService);
  private readonly guests = inject(GuestDeckService);
  private readonly decksApi = inject(DecksApiService);
  private readonly auth = inject(AuthSession);
  private readonly features = inject(FeatureAccess, { optional: true });
  private readonly overlay = inject(AcOverlayService, { optional: true });
  protected readonly bp = inject(AcBreakpointService);
  protected readonly maxNameLength = MAX_DECK_NAME_LENGTH;
  protected readonly name = signal('');
  protected readonly format = signal<DeckFormat>('standard');
  private readonly formatList = visibleFormats();
  protected readonly formats = this.formatList.map((f) => ({ value: f.value, label: f.label }));
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly equinoxEnabled = computed(() => this.features?.isActive('equinox-import') ?? true);
  protected readonly mode = signal<ImportMode>(
    this.ref.data.mode === 'equinox' && !(this.features?.isActive('equinox-import') ?? true) ? 'list' : this.ref.data.mode,
  );
  protected readonly modes = computed(() => {
    const list = [{ value: 'list' as ImportMode, label: $localize`:@@decks.import.modeList:Liste de cartes` }];
    if (this.equinoxEnabled()) {
      list.push({ value: 'equinox' as ImportMode, label: $localize`:@@decks.import.modeEquinox:Export altered.gg` });
    }
    return list;
  });

  /** During an import, a close by the user (cross, Escape, backdrop, Back) asks to cancel it first. */
  protected guardClose(busy: boolean, equinox: EquinoxImport): void {
    this.ref.closeGuard.set(
      busy
        ? () => {
            equinox.askCancel();
            return false;
          }
        : null,
    );
  }

  protected setMode(next: ImportMode | undefined): void {
    if (this.busy()) return;
    this.mode.set(next ?? 'list');
  }

  protected onTextInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLTextAreaElement) this.text.set(el.value);
  }

  protected setFormat(value: string): void {
    this.format.set(this.formatList.find((f) => f.value === value)?.value ?? 'standard');
  }

  protected signIn(): void {
    this.overlay?.yieldHistoryToNavigation();
    this.ref.close();
    this.auth.login();
  }

  run(): void {
    if (this.busy()) return;
    const { rows, invalidLines } = parseDecklistDetailed(this.text());
    if (invalidLines.length) {
      const sample = invalidLines.slice(0, 3).join(', ');
      this.error.set($localize`:@@decks.import.invalidLines:Lignes non reconnues : ${sample}:lines:. Corrigez la liste puis réessayez.`);
      return;
    }
    if (!rows.length) {
      this.error.set($localize`:@@decks.import.noLines:Aucune ligne reconnue. Format attendu : « quantité référence ».`);
      return;
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      this.error.set(importErrorMessage(new HttpErrorResponse({ status: 400 })));
      return;
    }
    this.setBusy(true);
    this.error.set(null);
    this.api
      .batch(
        rows.map((r) => r.reference),
        cardLocale(),
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.setBusy(false);
          this.error.set($localize`:@@decks.import.errCards:Impossible de vérifier les cartes de la liste. Réessayez.`);
        },
        next: (cards) => {
          const byRef = new Map(cards.map((c) => [c.reference.toUpperCase(), c]));
          // A reference the cards API does not know would make a deck line without a card.
          const unknown = rows.filter((r) => !byRef.has(r.reference)).map((r) => r.reference);
          if (unknown.length) {
            this.setBusy(false);
            const shown =
              unknown.length > MAX_UNKNOWN_DISPLAY
                ? `${unknown.slice(0, MAX_UNKNOWN_DISPLAY).join(', ')} (+${unknown.length - MAX_UNKNOWN_DISPLAY})`
                : unknown.join(', ');
            this.error.set($localize`:@@decks.import.unknownRefs:Références inconnues : ${shown}:refs:. Corrigez la liste puis réessayez.`);
            return;
          }
          const heroRows = rows.filter((r) => typeOf(byRef.get(r.reference)!) === 'HERO');
          if (heroRows.length > 1) {
            this.setBusy(false);
            this.error.set($localize`:@@decks.import.multipleHeroes:La liste contient plusieurs héros. Gardez un seul héros puis réessayez.`);
            return;
          }
          let hero: DeckHero | null = null;
          const lines: DeckCardLine[] = rows.map((r) => {
            const card = byRef.get(r.reference)!;
            if (typeOf(card) === 'HERO' && !hero) {
              hero = {
                reference: card.reference,
                name: localizedText(card.name, cardLocale()) || card.reference,
                faction: card.faction?.code ?? factionFromReference(card.reference),
              };
            }
            return cardToLine(card, typeOf(card) === 'HERO' ? 1 : r.quantity);
          });
          const name = this.name().trim().slice(0, MAX_DECK_NAME_LENGTH) || $localize`:@@decks.import.defaultName:Deck importé`;
          const format = this.format();
          if (!this.auth.isLoggedIn()) {
            const deck = this.guests.create({ name, format, hero, deckCards: lines });
            this.setBusy(false);
            this.ref.close({ deckId: deck.id });
            return;
          }
          // Signed in: an account deck, as « Nouveau deck » does. On a refusal the window stays open with the list.
          const deckCards = lines.map((l) => ({ cardReference: l.cardReference, quantity: l.quantity }));
          this.decksApi
            .create({ name, format, isPublic: false, isDraft: false, deckCards })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (deck) => {
                this.setBusy(false);
                this.ref.close({ deckId: deck.id });
              },
              error: (err: unknown) => {
                this.setBusy(false);
                this.error.set(importErrorMessage(err));
              },
            });
        },
      });
  }

  /** While a list is imported, a close by the user (cross, Escape, backdrop, Back) is ignored. */
  private setBusy(busy: boolean): void {
    this.busy.set(busy);
    this.ref.closeGuard.set(busy ? () => false : null);
  }
}

function importErrorMessage(err: unknown): string {
  const status = err instanceof HttpErrorResponse ? err.status : -1;
  if (status === 0) return $localize`:@@decks.import.errNetwork:Impossible de joindre le serveur. Vérifiez votre connexion.`;
  if (status === 401) return $localize`:@@decks.import.errSession:Session expirée : reconnectez-vous.`;
  if (status === 400 || status === 422) return $localize`:@@decks.import.errRejected:Le serveur refuse ce deck : vérifiez les références de la liste.`;
  return $localize`:@@decks.import.errServer:Le deck n’a pas pu être créé sur votre compte. Réessayez.`;
}

export function openImportDeck(overlay: AcOverlayService, mode: ImportMode = 'list') {
  return overlay.open<ImportDeckOverlay, ImportResult>(ImportDeckOverlay, {
    title: $localize`:@@decks.import.titleDecks:Importer des decks`,
    width: 560,
    data: { mode },
  });
}
