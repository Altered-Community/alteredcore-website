import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { DeckSettingsOverlay, openDeckSettings, type DeckSettings } from './deck-settings.overlay';

describe('DeckSettingsOverlay', () => {
  const initial: DeckSettings = {
    name: '  Mon deck  ',
    description: '  Notes  ',
    hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra & Oddball', faction: 'AX' },
    format: 'standard',
    isPublic: true,
  };

  it('trims name and description on save and refuses saving an empty name', () => {
    const ref = new AcOverlayRef<DeckSettings, DeckSettings>(initial);
    const closeSpy = vi.spyOn(ref, 'close');
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckSettingsOverlay);
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    cmp.save();
    expect(closeSpy).toHaveBeenCalledWith({
      name: 'Mon deck',
      description: 'Notes',
      hero: initial.hero,
      format: 'standard',
      isPublic: true,
    });

    closeSpy.mockClear();
    const blankRef = new AcOverlayRef<DeckSettings, DeckSettings>({ ...initial, name: '   ' });
    const blankClose = vi.spyOn(blankRef, 'close');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: AcOverlayRef, useValue: blankRef }] });
    const blankFixture = TestBed.createComponent(DeckSettingsOverlay);
    blankFixture.detectChanges();
    blankFixture.componentInstance.save();
    expect(blankClose).not.toHaveBeenCalled();
  });

  it('updates the hero when openHeroPickerStep resolves with a selection', () => {
    const ref = new AcOverlayRef<DeckSettings, DeckSettings>(initial);
    const stepRef = new AcOverlayRef({ reference: 'ALT_CORE_B_BR_01_C', name: 'Kojo & Booda', faction: 'BR' });
    ref.openStep = vi.fn().mockReturnValue(stepRef) as unknown as AcOverlayRef['openStep'];
    const closeSpy = vi.spyOn(ref, 'close');

    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckSettingsOverlay);
    fixture.detectChanges();

    fixture.componentInstance.changeHero();
    stepRef.notifyClosed({ reference: 'ALT_CORE_B_BR_01_C', name: 'Kojo & Booda', faction: 'BR' });
    fixture.componentInstance.save();
    expect(closeSpy).toHaveBeenCalledWith(
      expect.objectContaining({ hero: { reference: 'ALT_CORE_B_BR_01_C', name: 'Kojo & Booda', faction: 'BR' }, heroChanged: true }),
    );
  });

  it('openDeckSettings opens the overlay with the current settings', () => {
    const returned = new AcOverlayRef<DeckSettings, DeckSettings>(initial);
    const overlay = { open: vi.fn().mockReturnValue(returned) } as unknown as AcOverlayService;
    expect(openDeckSettings(overlay, initial)).toBe(returned);
    expect(overlay.open).toHaveBeenCalledWith(DeckSettingsOverlay, expect.objectContaining({ data: initial, width: 520 }));
  });
});
