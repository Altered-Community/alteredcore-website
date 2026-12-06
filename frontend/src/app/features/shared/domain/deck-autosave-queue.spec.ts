import { Subject } from 'rxjs';
import { vi } from 'vitest';
import { DeckAutosaveQueue } from './deck-autosave-queue';
import type { Deck, DeckWrite } from './models';

interface PendingPatch {
  id: string;
  payload: Partial<DeckWrite>;
  keepalive: boolean;
  subject: Subject<Deck | null>;
}

describe('DeckAutosaveQueue', () => {
  function setup(initialId: string | null = 'deck-1', loggedIn = true) {
    let deckId: string | null = initialId;
    let canSaveRemote = loggedIn;
    let name = 'Initial';
    const guestSaves: string[] = [];
    const remoteSaved: (Deck | null | undefined)[] = [];
    const patches: PendingPatch[] = [];

    const queue = new DeckAutosaveQueue({
      currentDeckId: () => deckId,
      isGuestId: (id) => id.startsWith('guest-'),
      canSaveRemote: () => canSaveRemote,
      saveGuest: (id) => guestSaves.push(id),
      buildPayload: () => ({ name }),
      patchRemote: (id, payload, { keepalive }) => {
        const subject = new Subject<Deck | null>();
        patches.push({ id, payload, keepalive, subject });
        return subject.asObservable();
      },
      onRemoteSaved: (saved) => remoteSaved.push(saved),
      formatError: () => 'save failed',
      unauthorizedError: () => 'unauthorized',
      delayMs: 50,
    });

    return {
      queue,
      patches,
      guestSaves,
      remoteSaved,
      setName: (v: string) => (name = v),
      setDeckId: (v: string | null) => (deckId = v),
      setLoggedIn: (v: boolean) => (canSaveRemote = v),
    };
  }

  it('saves guest decks synchronously on flush and clears saveError', () => {
    const { queue, guestSaves, patches } = setup('guest-1');
    queue.setError('previous error');
    queue.touch();
    expect(queue.saveState()).toBe('error');
    queue.flush();
    expect(guestSaves).toEqual(['guest-1']);
    expect(patches).toEqual([]);
    expect(queue.dirty()).toBe(false);
    expect(queue.saveError()).toBeNull();
    expect(queue.saveState()).toBe('saved');
  });

  it('serializes plain PATCH requests and sends the latest state last', () => {
    const { queue, patches, setName } = setup('deck-1');
    setName('First');
    queue.touch();
    queue.flush();
    expect(patches.length).toBe(1);
    expect(queue.saveState()).toBe('saving');

    setName('Second');
    queue.touch();
    queue.flush();
    expect(patches.length).toBe(1);

    patches[0].subject.next({ id: 'deck-1', name: 'First', format: 'standard' });
    patches[0].subject.complete();
    expect(queue.dirty()).toBe(true);
    expect(patches.length).toBe(2);
    expect(patches[1].payload).toEqual({ name: 'Second' });

    patches[1].subject.next({ id: 'deck-1', name: 'Second', format: 'standard' });
    patches[1].subject.complete();
    expect(queue.dirty()).toBe(false);
    expect(queue.saveState()).toBe('saved');
  });

  it('re-sends current state if an older plain request answers after a newer keepalive request', () => {
    const { queue, patches, setName } = setup('deck-1');
    setName('V1');
    queue.touch();
    queue.flush();
    const plain = patches[0];

    setName('V2');
    queue.touch();
    queue.flush({ keepalive: true });
    const kept = patches[1];
    expect(kept.keepalive).toBe(true);
    expect(kept.payload).toEqual({ name: 'V2' });

    kept.subject.next({ id: 'deck-1', name: 'V2', format: 'standard' });
    kept.subject.complete();
    plain.subject.next({ id: 'deck-1', name: 'V1', format: 'standard' });
    plain.subject.complete();

    expect(patches.length).toBe(3);
    expect(patches[2].payload).toEqual({ name: 'V2' });
  });

  it('drains queued saves for a previously opened deck after switching decks', () => {
    const { queue, patches, setName, setDeckId } = setup('deck-1');
    setName('D1-A');
    queue.touch();
    queue.flush();
    setName('D1-B');
    queue.touch();
    queue.flush();

    setDeckId('deck-2');
    queue.resetDeckStatus();
    setName('D2');

    patches[0].subject.next({ id: 'deck-1', name: 'D1-A', format: 'standard' });
    patches[0].subject.complete();
    expect(patches.length).toBe(2);
    expect(patches[1].id).toBe('deck-1');
    expect(patches[1].payload).toEqual({ name: 'D1-B' });
  });

  it('saveNow() reports unauthorized error when session expired before sending', () => {
    const { queue, setLoggedIn } = setup('deck-1', true);
    queue.touch();
    setLoggedIn(false);
    const out: boolean[] = [];
    queue.saveNow().subscribe((ok) => out.push(ok));
    expect(out).toEqual([false]);
    expect(queue.saveError()).toBe('unauthorized');
  });

  it('leavePage() returns true when the last save had failed', () => {
    const { queue, patches, setName } = setup('deck-1');
    setName('Unsaved');
    queue.touch();
    expect(queue.leavePage()).toBe(false);
    expect(patches[0].keepalive).toBe(true);
    patches[0].subject.error(new Error('500'));
    expect(queue.saveState()).toBe('error');
    expect(queue.leavePage()).toBe(true);
  });

  it('ignores stale errors from an older plain PATCH after a newer keepalive PATCH succeeds', () => {
    const { queue, patches, setName } = setup('deck-1');
    setName('V1');
    queue.touch();
    queue.flush();
    const plain = patches[0];

    setName('V2');
    queue.touch();
    queue.flush({ keepalive: true });
    const kept = patches[1];

    kept.subject.next({ id: 'deck-1', name: 'V2', format: 'standard' });
    kept.subject.complete();
    plain.subject.error(new Error('aborted'));

    expect(queue.saveError()).toBeNull();
    expect(queue.dirty()).toBe(false);
    expect(queue.saveState()).toBe('saved');
  });

  it('ignores stale onRemoteSaved when a newer save failed', () => {
    const { queue, patches, remoteSaved, setName } = setup('deck-1');
    setName('V1');
    queue.touch();
    queue.flush();
    const plain = patches[0];

    setName('V2');
    queue.touch();
    queue.flush({ keepalive: true });
    const kept = patches[1];

    kept.subject.error(new Error('500'));
    plain.subject.next({ id: 'deck-1', name: 'V1', format: 'standard' });
    plain.subject.complete();

    expect(remoteSaved).toEqual([]);
    expect(queue.saveState()).toBe('error');
    expect(queue.dirty()).toBe(true);
  });

  it('tracks acked revisions per deck across keepalive flushes', () => {
    const { queue, patches, setName, setDeckId } = setup('deck-1');
    setName('D1-A');
    queue.touch();
    queue.flush();
    setName('D1-B');
    queue.touch();
    queue.flush();

    setDeckId('deck-2');
    queue.resetDeckStatus();
    setName('D2-V1');
    queue.touch();
    queue.flush({ keepalive: true }); // sends D1-B keepalive and D2-V1 keepalive
    expect(patches.map((p) => p.id)).toEqual(['deck-1', 'deck-1', 'deck-2']);

    setName('D2-V2');
    queue.touch();
    queue.flush({ keepalive: true });
    const d2V1 = patches[2];
    const d2V2 = patches[3];

    // Confirm D2-V2, then confirm D1-B (different deck must not clobber D2's acked revision).
    d2V2.subject.next({ id: 'deck-2', name: 'D2-V2', format: 'standard' });
    d2V2.subject.complete();
    patches[1].subject.next({ id: 'deck-1', name: 'D1-B', format: 'standard' });
    patches[1].subject.complete();

    // Now D2-V1 arrives late: must still be detected as overtaken and trigger a resend of D2-V2.
    d2V1.subject.next({ id: 'deck-2', name: 'D2-V1', format: 'standard' });
    d2V1.subject.complete();
    expect(patches.at(-1)?.id).toBe('deck-2');
    expect(patches.at(-1)?.payload).toEqual({ name: 'D2-V2' });
  });

  it('settles saveNow() when session expires before a debounce timer fires', () => {
    vi.useFakeTimers();
    try {
      const { queue, patches, setName, setLoggedIn } = setup('deck-1', true);
      setName('V1');
      queue.touch();
      queue.flush();

      const out: boolean[] = [];
      queue.saveNow().subscribe((ok) => out.push(ok));

      // Edit again while V1 is in flight, creating a pending debounce timer.
      setName('V2');
      queue.touch();
      patches[0].subject.next({ id: 'deck-1', name: 'V1', format: 'standard' });
      patches[0].subject.complete();
      expect(out).toEqual([]);

      // Session expires before the debounce timer runs.
      setLoggedIn(false);
      vi.advanceTimersByTime(60);
      expect(out).toEqual([false]);
      expect(queue.saveError()).toBe('unauthorized');
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears saveError when a parallel keepalive PATCH of the same revision succeeds after the plain PATCH fails', () => {
    const { queue, patches, setName } = setup('deck-1');
    setName('V1');
    queue.touch();
    queue.flush();
    const plain = patches[0];

    queue.flush({ keepalive: true });
    const kept = patches[1];
    expect(kept.keepalive).toBe(true);

    plain.subject.error(new Error('500'));
    expect(queue.saving()).toBe(true);
    expect(queue.saveError()).toBe('save failed');

    kept.subject.next({ id: 'deck-1', name: 'V1', format: 'standard' });
    kept.subject.complete();
    expect(queue.saving()).toBe(false);
    expect(queue.saveError()).toBeNull();
    expect(queue.dirty()).toBe(false);
    expect(queue.saveState()).toBe('saved');
  });

  it('resends the previous deck’s acknowledged snapshot on overtaken after switching decks', () => {
    const { queue, patches, setName, setDeckId } = setup('deck-1');
    setName('D1-V1');
    queue.touch();
    queue.flush();
    const plain = patches[0];

    setName('D1-V2');
    queue.touch();
    queue.flush({ keepalive: true });
    const kept = patches[1];

    kept.subject.next({ id: 'deck-1', name: 'D1-V2', format: 'standard' });
    kept.subject.complete();

    setDeckId('deck-2');
    queue.resetDeckStatus();
    setName('D2-NEW');

    // Older D1-V1 arrives after the user switched to deck-2: must re-send D1-V2, never D2-NEW.
    plain.subject.next({ id: 'deck-1', name: 'D1-V1', format: 'standard' });
    plain.subject.complete();
    expect(patches.length).toBe(3);
    expect(patches[2].id).toBe('deck-1');
    expect(patches[2].payload).toEqual({ name: 'D1-V2' });
  });

  it('keeps saving true and saveNow() waiting until every in-flight write for that deck settles', () => {
    const { queue, patches, setName } = setup('deck-1');
    setName('V1');
    queue.touch();
    queue.flush();
    queue.flush({ keepalive: true });
    const [plain, kept] = patches;

    const results: boolean[] = [];
    queue.saveNow().subscribe((ok) => results.push(ok));

    plain.subject.next({ id: 'deck-1', name: 'V1', format: 'standard' });
    plain.subject.complete();
    expect(queue.saving()).toBe(true);
    expect(results).toEqual([]);

    kept.subject.next({ id: 'deck-1', name: 'V1', format: 'standard' });
    kept.subject.complete();
    expect(queue.saving()).toBe(false);
    expect(results).toEqual([true]);
  });

  it('scopes staleError per deck so another deck’s higher revision never hides the current deck’s error', () => {
    const { queue, patches, setName, setDeckId } = setup('deck-1');
    setName('D1-V1');
    queue.touch();
    queue.flush();
    const d1 = patches[0];

    // Switch to deck-2, queue & keepalive-flush a higher global revision on deck-2, then switch back to deck-1.
    setDeckId('deck-2');
    queue.resetDeckStatus();
    setName('D2-V1');
    queue.touch();
    queue.flush({ keepalive: true });

    setDeckId('deck-1');
    d1.subject.error(new Error('500'));
    expect(queue.saveError()).toBe('save failed');
  });

  it('cancels pending debounce timer in dropQueued() and resetDeckStatus()', () => {
    vi.useFakeTimers();
    try {
      const { queue, patches, setName } = setup('deck-1');
      setName('Draft');
      queue.touch();
      queue.dropQueued('deck-1');
      vi.advanceTimersByTime(100);
      expect(patches).toEqual([]);

      queue.touch();
      queue.resetDeckStatus();
      vi.advanceTimersByTime(100);
      expect(patches).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
