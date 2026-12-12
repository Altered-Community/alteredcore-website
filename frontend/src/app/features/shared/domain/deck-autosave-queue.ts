import { computed, signal } from '@angular/core';
import { Observable, Subject, of } from 'rxjs';
import { filter, map, take } from 'rxjs/operators';
import type { DeckSaveState } from '../../../ui/metier/card-models';
import type { Deck, DeckWrite } from './models';

export const SAVE_DELAY_MS = 400;
export type { DeckSaveState };

export interface DeckAutosavePorts {
  currentDeckId: () => string | null;
  isGuestId: (id: string) => boolean;
  canSaveRemote: () => boolean;
  saveGuest: (id: string) => void;
  buildPayload: () => Partial<DeckWrite>;
  patchRemote: (id: string, payload: Partial<DeckWrite>, options: { keepalive: boolean }) => Observable<Deck | null | undefined>;
  onRemoteSaved: (saved: Deck | null | undefined) => void;
  formatError: (err: unknown) => string;
  unauthorizedError: () => string;
  delayMs?: number;
}

interface InFlightEntry {
  revision: number;
  keepalive: boolean;
}

interface QueuedSave {
  revision: number;
  payload: Partial<DeckWrite>;
  overtaken?: boolean;
}

/**
 * Single-flight, revision-tracked autosave state machine for `DeckStore`.
 * Guarantees at most one plain PATCH is in flight at a time, preserves queued saves for decks
 * already navigated away from, supports `keepalive` page-unload resends, and re-sends if an
 * older request overtakes a newer `keepalive` acknowledgment.
 */
export class DeckAutosaveQueue {
  /** A save request to the decks API is running. */
  readonly saving = signal(false);
  /** Last save refused or unreachable: displayable message, with the API's violations. `null` after a save succeeds. */
  readonly saveError = signal<string | null>(null);
  /** Changes not written yet (waiting for the save delay, being sent, or refused). */
  readonly dirty = signal(false);
  /** At least one save of this deck succeeded since it was opened. */
  private readonly saved = signal(false);
  readonly saveState = computed<DeckSaveState>(() => {
    if (this.saving()) return 'saving';
    if (this.saveError()) return 'error';
    if (this.dirty()) return 'pending';
    return this.saved() ? 'saved' : 'idle';
  });

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveTimerDeckId: string | null = null;
  /** Bumped by each change; a save only marks the deck clean when no change came after what it sent. */
  private revision = 0;
  /** Active save requests per deck ID (multiple may run concurrently during `keepalive` flushes). */
  private readonly inFlightByDeck = new Map<string, Set<InFlightEntry>>();
  /** Out-of-band operation (`createDeck`, `moveToAccount`) sharing the saving indicator. */
  private externalSaving = false;
  /**
   * Saves that waited for the running request, by deck: the payload is built when queued, so it
   * still writes that deck after another one is opened meanwhile.
   */
  private readonly queued = new Map<string, QueuedSave>();
  /**
   * Newest revision the decks API confirmed, per deck. A `keepalive` save runs next to a plain one: when the
   * older one answers last, it may have been written last too, so the latest acknowledged state is sent again.
   */
  private readonly acked = new Map<string, number>();
  /** Newest acknowledged payload per deck while older requests for that deck are still in flight. */
  private readonly ackedPayload = new Map<string, { revision: number; payload: Partial<DeckWrite> }>();
  /** Highest revision actually dispatched to the decks API, per deck (to drop stale responses after newer failures). */
  private readonly highestSent = new Map<string, number>();
  /** A save request answered (and the next queued one, if any, was sent): `saveNow()` checks whether it is done. */
  private readonly settled = new Subject<void>();

  private readonly delayMs: number;

  constructor(private readonly ports: DeckAutosavePorts) {
    this.delayMs = ports.delayMs ?? SAVE_DELAY_MS;
  }

  /** Marks the open deck dirty and schedules a debounced save. */
  touch(): void {
    this.revision++;
    this.dirty.set(true);
    this.clearSaveTimer();
    const scheduledId = this.ports.currentDeckId();
    this.saveTimerDeckId = scheduledId;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveTimerDeckId = null;
      if (this.ports.currentDeckId() !== scheduledId) return;
      this.save();
    }, this.delayMs);
  }

  /**
   * Writes pending changes immediately (navigation away, tests). `keepalive` when the page is
   * being left: whatever is not saved yet (waiting, queued behind a running request, refused, or
   * sent by a plain request the browser would cancel) is sent again as a `keepalive` request,
   * which the browser completes after the page is gone.
   */
  flush(options: { keepalive?: boolean } = {}): void {
    const keepalive = !!options.keepalive;
    if (keepalive) {
      for (const [id, q] of [...this.queued]) {
        if (id === this.ports.currentDeckId()) continue;
        this.queued.delete(id);
        this.send(id, q.revision, q.payload, true);
      }
    }
    if (this.saveTimer) {
      this.clearSaveTimer();
      this.save(keepalive);
    } else if (keepalive && this.dirty()) {
      this.save(true);
    }
  }

  /**
   * The page is being unloaded: flushes with `keepalive`, then tells whether changes may still be
   * lost, so the browser asks before leaving: the last save failed (sending it again may fail too),
   * or the changes could not be sent at all.
   */
  leavePage(): boolean {
    const failed = !!this.saveError();
    this.flush({ keepalive: true });
    const id = this.ports.currentDeckId();
    const currentSaving = id ? this.hasDeckInFlight(id) : this.saving();
    return failed || (this.dirty() && !currentSaving);
  }

  /**
   * Writes the open deck now, without waiting for the save delay, and emits once: `true` when every change is saved,
   * `false` when the save fails (message in `saveError`). « Partager » and « Terminer » wait for it, so the shared link
   * and the deck page show the latest changes. A failed save is sent again.
   */
  saveNow(): Observable<boolean> {
    this.clearSaveTimer();
    if (this.dirty() || this.saveError()) this.save();
    const id = this.ports.currentDeckId();
    // Signed out meanwhile (session expired): the changes cannot be sent, say so instead of failing silently.
    if (this.dirty() && id && !this.ports.isGuestId(id) && !this.ports.canSaveRemote()) {
      this.saveError.set(this.ports.unauthorizedError());
    }
    const done = () =>
      !this.saveTimer && (id ? !this.hasDeckInFlight(id) && !this.queued.has(id) : this.inFlightByDeck.size === 0);
    const saved = () => !this.saveError() && !this.dirty();
    if (done()) return of(saved());
    return this.settled.pipe(filter(done), take(1), map(saved));
  }

  /** Sends the deck again after a failed save (« Réessayer »). */
  retrySave(): void {
    this.clearSaveTimer();
    this.save();
  }

  /** Drops any queued save and pending timer for a deleted deck. */
  dropQueued(id: string): void {
    if (this.saveTimer && (this.saveTimerDeckId === id || this.ports.currentDeckId() === id)) {
      this.clearSaveTimer();
    }
    this.queued.delete(id);
    this.acked.delete(id);
    this.ackedPayload.delete(id);
    this.highestSent.delete(id);
  }

  /** Cancels a pending debounce timer and clears dirty (used before delete or after `moveToAccount()` replaces a guest deck). */
  cancelPending(): void {
    this.clearSaveTimer();
    this.dirty.set(false);
  }

  /** Resets the per-deck UI status signals (in-flight/queued saves for previous decks keep running). */
  resetDeckStatus(): void {
    this.clearSaveTimer();
    this.dirty.set(false);
    this.saveError.set(null);
    this.saved.set(false);
  }

  /** Sets `saving` for out-of-band operations (`createDeck`, `moveToAccount`) sharing the indicator. */
  setSaving(value: boolean): void {
    this.externalSaving = value;
    this.syncSaving();
  }

  /** Sets `saveError` for out-of-band operations (`moveToAccount`) sharing the error channel. */
  setError(message: string | null): void {
    this.saveError.set(message);
  }

  private clearSaveTimer(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveTimerDeckId = null;
  }

  private hasDeckInFlight(id: string): boolean {
    return (this.inFlightByDeck.get(id)?.size ?? 0) > 0;
  }

  private syncSaving(): void {
    this.saving.set(this.externalSaving || this.inFlightByDeck.size > 0);
  }

  private save(keepalive = false): void {
    const id = this.ports.currentDeckId();
    if (!id || (!this.dirty() && !this.saveError())) return;
    if (this.ports.isGuestId(id)) {
      this.ports.saveGuest(id);
      this.dirty.set(false);
      this.saved.set(true);
      // Written on this device: a refused move to the account (`moveToAccount`) is no longer the last word.
      this.saveError.set(null);
      return;
    }
    if (!this.ports.canSaveRemote()) {
      if (!keepalive && this.dirty()) this.saveError.set(this.ports.unauthorizedError());
      this.settled.next();
      return;
    }
    const revision = this.revision;
    const deckFlight = this.inFlightByDeck.get(id);
    if (keepalive && deckFlight) {
      for (const active of deckFlight) {
        if (active.revision === revision && active.keepalive) return;
      }
    }
    const payload = this.ports.buildPayload();
    if (this.inFlightByDeck.size > 0 && !keepalive) {
      // One request at a time, so an older state never lands after a newer one.
      this.queued.set(id, { revision, payload });
      return;
    }
    // This request carries the newest state of the deck.
    this.queued.delete(id);
    this.send(id, revision, payload, keepalive);
  }

  private sendCurrentIfAllowed(id: string, revision: number, payload: Partial<DeckWrite>): void {
    if (this.ports.isGuestId(id)) {
      this.ports.saveGuest(id);
      this.dirty.set(false);
      this.saved.set(true);
      this.saveError.set(null);
      return;
    }
    if (!this.ports.canSaveRemote()) {
      if (this.dirty()) this.saveError.set(this.ports.unauthorizedError());
      return;
    }
    this.send(id, revision, payload, false);
  }

  private send(id: string, revision: number, payload: Partial<DeckWrite>, keepalive: boolean): void {
    const entry: InFlightEntry = { revision, keepalive };
    let set = this.inFlightByDeck.get(id);
    if (!set) {
      set = new Set();
      this.inFlightByDeck.set(id, set);
    }
    set.add(entry);
    this.highestSent.set(id, Math.max(this.highestSent.get(id) ?? 0, revision));
    this.syncSaving();
    if (this.ports.currentDeckId() === id) this.saveError.set(null);
    this.ports.patchRemote(id, payload, { keepalive }).subscribe({
      next: (saved) => {
        const prevAcked = this.acked.get(id) ?? 0;
        const overtaken = prevAcked > revision;
        if (!overtaken) {
          this.acked.set(id, revision);
          this.ackedPayload.set(id, { revision, payload });
        }
        const stale = revision < (this.highestSent.get(id) ?? 0);
        const isCurrent = this.settle(id, entry);
        if (overtaken) {
          // A newer save answered first: this older state may have been written last.
          if (isCurrent) {
            this.dirty.set(true);
            this.queued.set(id, { revision: this.revision, payload: this.ports.buildPayload(), overtaken: true });
          } else {
            const existing = this.queued.get(id);
            const latest = this.ackedPayload.get(id);
            if (latest && (!existing || existing.revision < latest.revision)) {
              this.queued.set(id, { revision: latest.revision, payload: latest.payload, overtaken: true });
            }
          }
        } else if (isCurrent && !stale) {
          this.saveError.set(null);
          this.saved.set(true);
          this.ports.onRemoteSaved(saved);
          if (revision === this.revision) this.dirty.set(false);
        }
        if (!this.hasDeckInFlight(id)) this.ackedPayload.delete(id);
        // Also when the deck was left meanwhile: a queued save may be another deck's.
        this.sendQueued();
        this.settled.next();
      },
      error: (err: unknown) => {
        const prevAcked = this.acked.get(id) ?? 0;
        const highest = this.highestSent.get(id) ?? 0;
        const staleError = revision < prevAcked || highest > revision;
        if (this.settle(id, entry) && !staleError) {
          // Changes made meanwhile stay dirty: they go with « Réessayer » or the next change.
          this.queued.delete(id);
          this.saveError.set(this.ports.formatError(err));
        }
        if (!this.hasDeckInFlight(id)) this.ackedPayload.delete(id);
        this.sendQueued();
        this.settled.next();
      },
    });
  }

  /**
   * Sends a save that waited for the running request, once none runs: the open deck's current
   * state (unless a change is about to be saved anyway), or the payload queued for a deck left since.
   */
  private sendQueued(): void {
    for (const [id, q] of [...this.queued]) {
      if (this.hasDeckInFlight(id)) continue;
      if (!q.overtaken && this.inFlightByDeck.size > 0) continue;
      this.queued.delete(id);
      if (id !== this.ports.currentDeckId()) {
        this.send(id, q.revision, q.payload, false);
        return;
      }
      if (!this.saveTimer) {
        if (q.overtaken) this.sendCurrentIfAllowed(id, this.revision, this.ports.buildPayload());
        else this.save();
        return;
      }
    }
  }

  /** Ends one running request; `false` when the deck was left meanwhile (its UI status is ignored). */
  private settle(id: string, entry: InFlightEntry): boolean {
    const set = this.inFlightByDeck.get(id);
    if (set) {
      set.delete(entry);
      if (set.size === 0) this.inFlightByDeck.delete(id);
    }
    this.syncSaving();
    return this.ports.currentDeckId() === id;
  }
}
