import { Component, computed, inject, signal } from '@angular/core';
import { heroArtSources } from '../domain/card-art';
import { bgaTag, heroOnBga, visibleFormats, type FormatInfo } from '../domain/formats';
import { MAX_DECK_NAME_LENGTH, type DeckFormat, type DeckHero } from '../domain/models';
import { AcButton } from '../../../ui/buttons';
import { AcInput, AcRadioCard, AcSegmented, AcTextarea } from '../../../ui/fields';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcCardArt } from '../../../ui/metier';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { openHeroPickerStep } from '../hero-picker/hero-picker.overlay';
import { VISIBILITY_OPTIONS } from '../new-deck/new-deck.overlay';

export interface DeckSettings {
  name: string;
  description: string;
  hero: DeckHero | null;
  format: DeckFormat;
  isPublic: boolean;
  /** Present and `true` only when the user explicitly picked a hero via `changeHero()`. */
  heroChanged?: boolean;
}

/**
 * ac-deck-settings — « Réglages du deck » (nom, héros, visibilité, description, format), same content in
 * window and sheet: the only place to rename a deck in the compact layout.
 */
@Component({
  selector: 'ac-deck-settings',
  imports: [AcButton, AcInput, AcRadioCard, AcSegmented, AcTextarea, AcCardArt],
  host: { class: 'ac-overlay-content' },
  templateUrl: './deck-settings.overlay.html',
  styleUrl: './deck-settings.overlay.scss',
})
export class DeckSettingsOverlay {
  protected readonly ref = inject<AcOverlayRef<DeckSettings, DeckSettings>>(AcOverlayRef);
  protected readonly bp = inject(AcBreakpointService);
  protected readonly formats = computed(() => visibleFormats());
  /** BGA tag of a format, « Héros indispo. BGA » when the chosen hero is not on Board Game Arena (as on the site). */
  protected tagOf(f: FormatInfo): { label: string; tone: 'green' | 'violet' | 'red' } {
    const hero = this.hero();
    return bgaTag(f, !!hero && !heroOnBga([hero.reference]));
  }
  protected readonly visibility = VISIBILITY_OPTIONS;
  protected readonly noHero = $localize`:@@shared.deckSettings.noHero:Aucun héros`;

  protected readonly maxNameLength = MAX_DECK_NAME_LENGTH;
  protected readonly name = signal(this.ref.data.name);
  protected readonly description = signal(this.ref.data.description);
  protected readonly hero = signal<DeckHero | null>(this.ref.data.hero);
  private heroChanged = false;
  /** The hero's illustration alone, without the card frame (the deck bar's art). */
  protected readonly heroArt = computed(() => {
    const ref = this.hero()?.reference;
    return ref ? heroArtSources(ref) : null;
  });
  protected readonly format = signal<DeckFormat>(this.ref.data.format);
  protected readonly isPublic = signal<boolean | undefined>(this.ref.data.isPublic);

  changeHero(): void {
    openHeroPickerStep(this.ref, this.hero()).afterClosed.subscribe((h) => {
      if (!h) return;
      this.hero.set(h);
      this.heroChanged = true;
    });
  }

  save(): void {
    const name = this.name().trim().slice(0, MAX_DECK_NAME_LENGTH);
    if (!name) return;
    this.ref.close({
      name,
      description: this.description().trim(),
      hero: this.hero(),
      format: this.format(),
      isPublic: !!this.isPublic(),
      ...(this.heroChanged ? { heroChanged: true } : {}),
    });
  }
}

export function openDeckSettings(overlay: AcOverlayService, current: DeckSettings): AcOverlayRef<DeckSettings, DeckSettings> {
  return overlay.open<DeckSettingsOverlay, DeckSettings, DeckSettings>(DeckSettingsOverlay, {
    title: $localize`:@@shared.deckSettings.title:Réglages du deck`,
    data: current,
    width: 520,
  });
}
