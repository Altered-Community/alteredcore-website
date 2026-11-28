import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcIcon, type AcIconName } from '../../../ui/icon';

export type OwnershipTab = 'hub' | 'collection' | 'boosters' | 'history' | 'alt-arts';

interface SubnavLink {
  id: OwnershipTab;
  path: string;
  queryParams?: Record<string, string>;
  icon: AcIconName;
  label: string;
}

@Component({
  selector: 'app-ownership-subnav',
  imports: [RouterLink, AcIcon],
  templateUrl: './ownership-subnav.html',
  styleUrl: './ownership-subnav.scss',
})
export class OwnershipSubnav {
  readonly active = input.required<OwnershipTab>();
  readonly boosterCount = input<number | null>(null);

  protected readonly ariaLabel = $localize`:@@ownership.subnav.aria:Navigation propriété numérique`;
  protected readonly links: SubnavLink[] = [
    { id: 'hub', path: '/pages/ownership', icon: 'compass', label: $localize`:@@ownership.nav.hub:Aperçu` },
    {
      id: 'collection',
      path: '/pages/ownership-collection',
      queryParams: { source: 'owned' },
      icon: 'layers',
      label: $localize`:@@ownership.nav.collection:Collection`,
    },
    { id: 'boosters', path: '/pages/boosters', icon: 'gift', label: $localize`:@@ownership.nav.boosters:Boosters` },
    { id: 'history', path: '/pages/history', icon: 'history', label: $localize`:@@ownership.nav.history:Historique` },
    { id: 'alt-arts', path: '/pages/alt-arts', icon: 'palette', label: $localize`:@@ownership.nav.altArts:Arts alternatifs` },
  ];
}
