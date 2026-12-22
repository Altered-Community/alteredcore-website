import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { DeckStore } from '../../shared/domain/deck-store';
import { AcOverlayRef } from '../../../ui/overlay';
import { ShareDeckOverlay, qrPath, type ShareDeckData } from './share-deck.overlay';

describe('ShareDeckOverlay', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns null from qrPath when input exceeds QR capacity (WND-055)', () => {
    expect(qrPath('https://alteredcore.org/pages/decks/1')).not.toBeNull();
    expect(qrPath('x'.repeat(5000))).toBeNull();
  });

  it('shows role=alert on clipboard failure and clears copiedTimer on destroy (WND-050, WND-055)', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    const ref = new AcOverlayRef<void, ShareDeckData>({ url: 'https://alteredcore.org/pages/decks/1', privateOwned: false });
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: DeckStore, useValue: { actionError: signal<string | null>(null), makePublic: () => of(true) } },
      ],
    });
    const fixture = TestBed.createComponent(ShareDeckOverlay);
    fixture.detectChanges();
    const cmp = fixture.componentInstance as unknown as { copy(): Promise<void> };

    await cmp.copy();
    fixture.detectChanges();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Copie impossible');

    await cmp.copy();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
    expect(vi.getTimerCount()).toBe(1);
    fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('guards concurrent makePublic calls and shows fallback error when actionError is null (WND-034, WND-055)', () => {
    const subject = new Subject<boolean>();
    const makePublic = vi.fn(() => subject.asObservable());
    const ref = new AcOverlayRef<void, ShareDeckData>({ url: 'https://alteredcore.org/pages/decks/1', privateOwned: true });
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: DeckStore, useValue: { actionError: signal<string | null>(null), makePublic } },
      ],
    });
    const fixture = TestBed.createComponent(ShareDeckOverlay);
    fixture.detectChanges();
    const cmp = fixture.componentInstance as unknown as { makePublic(): void };

    cmp.makePublic();
    cmp.makePublic();
    expect(makePublic).toHaveBeenCalledTimes(1);
    expect(ref.closeGuard()?.()).toBe(false);

    subject.next(false);
    fixture.detectChanges();
    expect(ref.closeGuard()?.()).toBe(true);
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Impossible de rendre ce deck public');
  });
});
