import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { DeckStore } from '../../shared/domain/deck-store';
import { AcNavigationHistory } from '../../../ui/nav';
import { AcOverlayService } from '../../../ui/overlay';
import { NewDeckPage } from './new-deck.page';

describe('NewDeckPage', () => {
  it('navigates to the decks list when the overlay is dismissed without prior history', () => {
    const overlayStub = { open: vi.fn(() => ({ afterClosed: of(undefined) })) };
    const storeStub = { createDeck: vi.fn() };
    TestBed.configureTestingModule({
      imports: [NewDeckPage],
      providers: [
        provideRouter([]),
        { provide: AcOverlayService, useValue: overlayStub },
        { provide: DeckStore, useValue: storeStub },
        { provide: AcNavigationHistory, useValue: { canGoBack: false } },
      ],
    });
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(NewDeckPage);
    fixture.detectChanges();
    TestBed.flushEffects();

    expect(overlayStub.open).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledWith('/pages/decks', { replaceUrl: true });
    expect(storeStub.createDeck).not.toHaveBeenCalled();
  });

  it('creates the deck and replaces URL with the editor route when submitted', () => {
    const overlayStub = { open: vi.fn(() => ({ afterClosed: of({ name: 'New', format: 'standard', hero: null }) })) };
    const storeStub = { createDeck: vi.fn(() => of({ id: 'deck-42' })) };
    const locationStub = { back: vi.fn() };
    TestBed.configureTestingModule({
      imports: [NewDeckPage],
      providers: [
        provideRouter([]),
        { provide: AcOverlayService, useValue: overlayStub },
        { provide: DeckStore, useValue: storeStub },
        { provide: AcNavigationHistory, useValue: { canGoBack: true } },
        { provide: Location, useValue: locationStub },
      ],
    });
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(NewDeckPage);
    fixture.detectChanges();
    TestBed.flushEffects();

    expect(storeStub.createDeck).toHaveBeenCalledTimes(1);
    expect(navSpy).toHaveBeenCalledWith(['/pages/decks', 'deck-42', 'edit'], { replaceUrl: true });
    expect(locationStub.back).not.toHaveBeenCalled();
  });
});
