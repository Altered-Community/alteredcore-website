import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminDeckVoteResponse } from '../../core/admin.models';
import { AdminDeckVotePage } from './deck-vote.page';

function makeDeckVote(overrides: Partial<AdminDeckVoteResponse> = {}): AdminDeckVoteResponse {
  return {
    featureActive: true,
    state: 'open',
    opensAt: '2026-04-01T10:00',
    closesAt: '2026-04-30T20:00',
    voters: 42,
    factions: [
      {
        faction: 'Axiom',
        decks: [
          {
            id: 'd1',
            faction: 'Axiom',
            hero: 'Treyst',
            author: 'Alice',
            difficulty: 'Medium',
            archetype: 'Combo',
            url: 'https://altered.gg/decks/1',
            active: true,
            placed: 20,
            points: 100,
            mean: 1.5,
            frustrating: 2,
            share: 0.456,
          },
          {
            id: 'd2',
            faction: 'Axiom',
            hero: 'Sierra',
            author: 'Bob',
            difficulty: 'Easy',
            archetype: 'Aggro',
            url: 'javascript:alert(1)',
            active: false,
            placed: 0,
            points: 0,
            mean: null,
            frustrating: 0,
            share: null,
          },
        ],
      },
    ],
    ...overrides,
  };
}

function mustQuery<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Element not found: ${selector}`);
  return el;
}

function setInputValue(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

interface SetupOptions {
  initial?: AdminDeckVoteResponse;
  initialError?: unknown;
  canEdit?: boolean;
  confirmResults?: boolean[];
}

function setup(opts: SetupOptions = {}) {
  const initial = opts.initial ?? makeDeckVote();
  const confirmQueue = [...(opts.confirmResults ?? [true])];

  const api = {
    getDeckVote: opts.initialError
      ? vi.fn().mockRejectedValueOnce(opts.initialError).mockResolvedValue(initial)
      : vi.fn().mockResolvedValue(initial),
    saveDeckVoteWindow: vi.fn().mockImplementation(async (opensAt: string, closesAt: string) => ({
      state: 'closed',
      opensAt,
      closesAt,
    })),
    refreshDeckVoteDecks: vi.fn().mockResolvedValue({ refreshed: 2, total: 2 }),
    toggleDeckVoteDeck: vi.fn().mockResolvedValue({ id: 'd1', active: false }),
  };

  const session = {
    canEdit: vi.fn().mockReturnValue(opts.canEdit ?? true),
    notify: vi.fn(),
  };

  const bootstrap = {
    siteUrl: vi.fn().mockImplementation((path: string) => `https://site.test${path}`),
  };

  const overlay = {
    open: vi.fn().mockImplementation(() => ({
      afterClosed: of(confirmQueue.length > 0 ? confirmQueue.shift() : false),
    })),
  };

  TestBed.configureTestingModule({
    imports: [AdminDeckVotePage],
    providers: [
      provideRouter([]),
      { provide: AdminApiService, useValue: api },
      { provide: AdminSessionService, useValue: session },
      { provide: SiteBootstrapService, useValue: bootstrap },
      { provide: AcOverlayService, useValue: overlay },
    ],
  });

  const fixture = TestBed.createComponent(AdminDeckVotePage);
  return { fixture, api, session, overlay };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminDeckVotePage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminDeckVotePage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('loads window, status badge, public URL, safe deck links, and formatted stats', async () => {
    const { fixture, api } = setup();
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(api.getDeckVote).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.deck-vote-status-bar .ac-badge--green')).not.toBeNull();
    expect(mustQuery(el, '.deck-vote-voters').textContent).toContain('42');
    expect(mustQuery<HTMLInputElement>(el, '#dcv-opens-at').value).toBe('2026-04-01T10:00');
    expect(mustQuery<HTMLInputElement>(el, '#dcv-closes-at').value).toBe('2026-04-30T20:00');
    expect(mustQuery<HTMLAnchorElement>(el, '.deck-vote-status-bar a').getAttribute('href')).toBe(
      'https://site.test/pages/deck-vote',
    );

    const rows = el.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('a.deck-vote-hero-link')?.getAttribute('href')).toBe('https://altered.gg/decks/1');
    expect(rows[0].textContent).toContain('1.50');
    expect(rows[0].textContent).toContain('45.6 %');
    // Unsafe javascript: URL rendered as plain text, not an anchor
    expect(rows[1].querySelector('a.deck-vote-hero-link')).toBeNull();
    expect(rows[1].classList.contains('deck-vote-row--inactive')).toBe(true);
    expect(rows[1].textContent).toContain('–');
  });

  it('validates voting window format and order, and handles save errors without clearing dirty state', async () => {
    const { fixture, api } = setup();
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const opensInput = mustQuery<HTMLInputElement>(el, '#dcv-opens-at');
    const closesInput = mustQuery<HTMLInputElement>(el, '#dcv-closes-at');
    const form = mustQuery<HTMLFormElement>(el, 'form');

    // Invalid format (use a text input target so datetime-local does not sanitize it to '')
    const badTarget = document.createElement('input');
    badTarget.value = 'not-a-date';
    const badInputEvent = new Event('input');
    Object.defineProperty(badInputEvent, 'target', { value: badTarget });
    opensInput.dispatchEvent(badInputEvent);
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveDeckVoteWindow).not.toHaveBeenCalled();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();

    // Editing clears error notice
    setInputValue(opensInput, '2026-05-10T12:00');
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).toBeNull();

    // Opens after closes
    setInputValue(closesInput, '2026-05-01T12:00');
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(api.saveDeckVoteWindow).not.toHaveBeenCalled();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();

    // Valid range, API error -> shows alert and keeps dirty state
    setInputValue(closesInput, '2026-05-20T18:00');
    api.saveDeckVoteWindow.mockRejectedValueOnce({ error: { error: 'save failed' } });
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);
    expect(mustQuery(el, '.ac-notice--danger[role="alert"]').textContent).toContain('save failed');
    expect(api.saveDeckVoteWindow).toHaveBeenCalledWith('2026-05-10T12:00', '2026-05-20T18:00');
  });

  it('tracks dirty snapshot across modify, revert, save, and canDeactivate', async () => {
    const { fixture, api, session, overlay } = setup({ confirmResults: [false, true] });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;
    const opensInput = mustQuery<HTMLInputElement>(el, '#dcv-opens-at');
    const closesInput = mustQuery<HTMLInputElement>(el, '#dcv-closes-at');
    const form = mustQuery<HTMLFormElement>(el, 'form');

    // Clean initially
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    // Modify -> dirty
    setInputValue(opensInput, '2026-04-02T10:00');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(false);

    // Revert to saved value -> clean again
    setInputValue(opensInput, '2026-04-01T10:00');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(1);

    // Modify again -> save updates snapshot -> clean & updates state badge
    setInputValue(opensInput, '2026-04-05T09:00');
    setInputValue(closesInput, '2026-04-25T21:00');
    fixture.detectChanges();
    expect(await cmp.canDeactivate()).toBe(true); // confirmed via queue[1]

    form.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.saveDeckVoteWindow).toHaveBeenCalledWith('2026-04-05T09:00', '2026-04-25T21:00');
    expect(session.notify).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.deck-vote-status-bar .ac-badge--green')).toBeNull();
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);
  });

  it('refreshes decks with success/warning tone and toggles deck active state', async () => {
    const { fixture, api, session } = setup();
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const refreshBtn = mustQuery<HTMLButtonElement>(el, '.deck-vote-refresh-row button');

    // Full refresh -> success
    refreshBtn.click();
    await flush(fixture);
    expect(api.refreshDeckVoteDecks).toHaveBeenCalledTimes(1);
    expect(api.getDeckVote).toHaveBeenCalledTimes(2);
    expect(session.notify).toHaveBeenLastCalledWith(expect.any(String), 'success');

    // Partial refresh -> warning
    api.refreshDeckVoteDecks.mockResolvedValueOnce({ refreshed: 1, total: 2 });
    refreshBtn.click();
    await flush(fixture);
    expect(session.notify).toHaveBeenLastCalledWith(expect.any(String), 'warning');

    // Toggle active deck
    const toggleBtn = mustQuery<HTMLButtonElement>(el, 'tbody tr:first-child button');
    toggleBtn.click();
    await flush(fixture);
    expect(api.toggleDeckVoteDeck).toHaveBeenCalledWith('d1');
    expect(api.getDeckVote).toHaveBeenCalledTimes(4);
  });

  it('renders load errors and disables mutations in read-only mode', async () => {
    const errSetup = setup({ initialError: { error: { error: 'load boom' } } });
    await flush(errSetup.fixture);
    expect(mustQuery(errSetup.fixture.nativeElement as HTMLElement, '.ac-notice--danger').textContent).toContain(
      'load boom',
    );
    expect(await errSetup.fixture.componentInstance.canDeactivate()).toBe(true);
    TestBed.resetTestingModule();

    const roSetup = setup({ canEdit: false });
    await flush(roSetup.fixture);
    const el = roSetup.fixture.nativeElement as HTMLElement;
    expect(mustQuery<HTMLInputElement>(el, '#dcv-opens-at').disabled).toBe(true);
    expect(mustQuery<HTMLInputElement>(el, '#dcv-closes-at').disabled).toBe(true);
    expect(mustQuery<HTMLButtonElement>(el, '.deck-vote-refresh-row button').disabled).toBe(true);
    expect(mustQuery<HTMLButtonElement>(el, 'tbody tr:first-child button').disabled).toBe(true);
    expect(el.querySelector('button[type="submit"]')).toBeNull();
  });
});
