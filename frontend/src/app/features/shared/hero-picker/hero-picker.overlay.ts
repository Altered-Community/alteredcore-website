import { Component, computed, inject, signal, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { CardCatalogService, type HeroGroup } from '../domain/card-catalog.service';
import { setOfReference } from '../domain/card-art';
import { heroOnBga } from '../domain/formats';
import { AcChip } from '../../../ui/chips';
import type { DeckHero } from '../domain/models';
import { AcButton } from '../../../ui/buttons';
import { AcFactionTabs, AcHeroSelector, factionName, type AcHeroOption } from '../../../ui/metier';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';

/** Heroes from the cards API for `ac-hero-selector`: `heroes` is null while loading; `error` on failure. */
export function injectHeroes(): { heroes: Signal<HeroGroup[] | null>; error: Signal<boolean> } {
  const api = inject(CardCatalogService);
  const error = signal(false);
  const heroes = toSignal(
    api.heroes().pipe(
      catchError(() => {
        error.set(true);
        return of([] as HeroGroup[]);
      }),
    ),
    { initialValue: null },
  );
  return { heroes, error: error.asReadonly() };
}

/** A numbered collector copy (trophy prints, a per-copy serial segment), offered only with « Numérotées ». */
function isSerializedPrint(ref: string): boolean {
  const parts = ref.split('_');
  return parts[1] === 'WCF25' || parts.length > 6;
}

/** « _XXX »: the API's « any copy » slot of a serialized print, never a card. */
function isPlaceholderPrint(ref: string): boolean {
  const parts = ref.split('_');
  return parts.length > 6 && parts.at(-1) === 'XXX';
}

/**
 * Heroes to choose from: one per hero, or with « Alt arts » every other print as its own choice (numbered copies with
 * « Numérotées » only), as the site's hero picker.
 */
export function heroChoices(heroes: readonly HeroGroup[] | null, options: { altArts: boolean; serialized: boolean }): AcHeroOption[] | null {
  if (!heroes) return null;
  const standard = (h: HeroGroup): AcHeroOption => ({ ...h, unavailableOnBga: !heroOnBga(h.prints.length ? h.prints.map((p) => p.reference) : [h.reference]) });
  if (!options.altArts) return heroes.map(standard);
  return heroes.flatMap((h) => [
    standard(h),
    ...h.prints
      .filter((p) => p.variation !== 'standard' && p.reference !== h.reference && !isPlaceholderPrint(p.reference) && (options.serialized || !isSerializedPrint(p.reference)))
      .map((p) => ({ reference: p.reference, name: `${h.name} · ${printLabel(p)}`, faction: h.faction, unavailableOnBga: !heroOnBga([p.reference]) })),
  ]);
}

function printLabel(p: { reference: string; variation: string }): string {
  const set = setOfReference(p.reference);
  const kind = p.variation === 'promo' ? 'Promo' : p.variation === 'serialized' ? $localize`:@@shared.heroPicker.serializedPrint:Numérotée` : p.variation;
  return `${kind} ${set}`.trim();
}

function heroPickerTitle(): string {
  return $localize`:@@shared.heroPicker.title:Choisir un héros`;
}

/** Same title and data for the step and the window. */
function heroPickerConfig(selected?: DeckHero | null): { title: string; data: HeroPickerData } {
  return { title: heroPickerTitle(), data: { selected } };
}

export interface HeroPickerData {
  selected?: DeckHero | null;
}

/** « Choisir un héros » — a step of « Réglages du deck », or its own window from the hero portrait. */
@Component({
  selector: 'app-hero-picker',
  imports: [AcFactionTabs, AcHeroSelector, AcButton, AcChip],
  host: { class: 'ac-overlay-content' },
  templateUrl: './hero-picker.overlay.html',
  styleUrl: './hero-picker.overlay.scss',
})
export class HeroPickerOverlay {
  protected readonly ref = inject<AcOverlayRef<DeckHero, HeroPickerData>>(AcOverlayRef);
  protected readonly bp = inject(AcBreakpointService);
  private readonly load = injectHeroes();
  protected readonly altArts = signal(false);
  protected readonly serialized = signal(false);
  protected readonly heroes = computed(() => heroChoices(this.load.heroes(), { altArts: this.altArts(), serialized: this.serialized() }));
  protected readonly error = this.load.error;
  protected readonly picked = signal<AcHeroOption | null>(this.ref.data?.selected ?? null);
  /** Pin preference captured when selecting a hero (preserves existing hero's pin status when unchanged). */
  private pickedDefaultArt: boolean | undefined = this.ref.data?.selected?.defaultArt;
  protected readonly faction = signal(this.ref.data?.selected?.faction || 'AX');

  constructor() {
    this.ref.title.set(heroPickerTitle());
    this.ref.description.set($localize`:@@shared.heroPicker.description:Le héros détermine votre faction et les cartes disponibles.`);
  }

  protected factionLabel(code: string): string {
    return factionName(code);
  }

  protected onAltArtsChange(enabled: boolean): void {
    this.altArts.set(enabled);
    if (!enabled) this.serialized.set(false);
  }

  protected onSelectHero(option: AcHeroOption | null): void {
    this.picked.set(option);
    // Without « Alt arts », a newly selected hero takes the player's default alt art.
    this.pickedDefaultArt = option ? !this.altArts() : undefined;
  }

  confirm(): void {
    const p = this.picked();
    if (!p) return;
    this.ref.close({
      reference: p.reference,
      name: p.name,
      faction: p.faction,
      ...(this.pickedDefaultArt ? { defaultArt: true } : {}),
    });
  }
}

/** Shows « Choisir un héros » in place of the content of `parent` (no second window). */
export function openHeroPickerStep(parent: Pick<AcOverlayRef, 'openStep'>, selected?: DeckHero | null): AcOverlayRef<DeckHero, HeroPickerData> {
  return parent.openStep<HeroPickerOverlay, DeckHero, HeroPickerData>(HeroPickerOverlay, heroPickerConfig(selected));
}

/** « Choisir un héros » in its own window / sheet: the shortcut of the hero portrait in the editor. */
export function openHeroPicker(overlay: AcOverlayService, selected?: DeckHero | null): AcOverlayRef<DeckHero, HeroPickerData> {
  return overlay.open<HeroPickerOverlay, DeckHero, HeroPickerData>(HeroPickerOverlay, { ...heroPickerConfig(selected), width: 520 });
}
