import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { LegalityDetailsOverlay, openLegalityDetails, type LegalityDetailsData } from './legality-details.overlay';

describe('LegalityDetailsOverlay', () => {
  it('renders format checks, failed rules, and translated error messages', () => {
    const data: LegalityDetailsData = {
      format: 'Standard',
      legality: {
        state: 'illegal',
        rules: ['deckSize'],
        errors: ['Il manque 3 cartes.'],
        issues: [],
        checks: [
          { rule: 'hero', ok: true },
          { rule: 'deckSize', ok: false },
        ],
      },
    };
    const ref = new AcOverlayRef<void, LegalityDetailsData>(data);
    TestBed.configureTestingModule({ providers: [{ provide: AcOverlayRef, useValue: ref }] });
    const fixture = TestBed.createComponent(LegalityDetailsOverlay);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Standard');
    expect(text).toContain('Il manque 3 cartes.');
  });

  it('openLegalityDetails delegates to AcOverlayService.open with width 480', () => {
    const data: LegalityDetailsData = {
      format: 'Frontier',
      legality: { state: 'unknown', rules: [], errors: [], issues: [], checks: [] },
    };
    const expected = new AcOverlayRef<void, LegalityDetailsData>(data);
    const overlay = { open: vi.fn().mockReturnValue(expected) } as unknown as AcOverlayService;
    expect(openLegalityDetails(overlay, data)).toBe(expected);
    expect(overlay.open).toHaveBeenCalledWith(LegalityDetailsOverlay, expect.objectContaining({ data, width: 480 }));
  });
});
