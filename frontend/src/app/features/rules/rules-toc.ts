export type RulesPhaseIcon = 'dawn' | 'noon' | 'afternoon' | 'dusk' | 'night';

export interface RulesTocSubItem {
  readonly id: string;
  readonly label: string;
  readonly icon: RulesPhaseIcon;
}

export interface RulesTocSection {
  readonly id: string;
  readonly label: string;
  readonly children?: readonly RulesTocSubItem[];
}

export const RULES_OBSERVED_IDS: readonly string[] = [
  'presentation',
  'materiel',
  'mise-en-place',
  'mana',
  'zones',
  'carte',
  'types-cartes',
  'jour',
  'phase-matin',
  'phase-midi',
  'phase-apres-midi',
  'phase-crepuscule',
  'phase-nuit',
  'reserve',
  'fin-partie',
  'regles-sup',
  'marqueurs',
  'mots-cles',
];

export function getRulesTocSections(): readonly RulesTocSection[] {
  return [
    { id: 'presentation', label: $localize`:@@rules.section.presentation:Présentation` },
    { id: 'materiel', label: $localize`:@@rules.section.materiel:Matériel` },
    { id: 'mise-en-place', label: $localize`:@@rules.section.setup:Mise en place` },
    { id: 'mana', label: $localize`:@@rules.section.mana:Orbes de Mana` },
    { id: 'zones', label: $localize`:@@rules.section.zones:Les zones de jeu` },
    { id: 'carte', label: $localize`:@@rules.section.card:Détail d'une carte` },
    { id: 'types-cartes', label: $localize`:@@rules.section.cardTypes:Types de cartes` },
    {
      id: 'jour',
      label: $localize`:@@rules.section.day:Un jour d'exploration`,
      children: [
        { id: 'phase-matin', label: $localize`:@@rules.section.morning:Matin`, icon: 'dawn' },
        { id: 'phase-midi', label: $localize`:@@rules.section.noon:Midi`, icon: 'noon' },
        { id: 'phase-apres-midi', label: $localize`:@@rules.section.afternoon:Après-midi`, icon: 'afternoon' },
        { id: 'phase-crepuscule', label: $localize`:@@rules.section.dusk:Crépuscule`, icon: 'dusk' },
        { id: 'phase-nuit', label: $localize`:@@rules.section.night:Nuit`, icon: 'night' },
      ],
    },
    { id: 'reserve', label: $localize`:@@rules.section.reserve:La Réserve` },
    { id: 'fin-partie', label: $localize`:@@rules.section.ending:Fin de la partie` },
    { id: 'regles-sup', label: $localize`:@@rules.section.additional:Règles supplémentaires` },
    { id: 'marqueurs', label: $localize`:@@rules.section.markers:Marqueurs & icônes` },
    { id: 'mots-cles', label: $localize`:@@rules.section.keywords:Mots-clés` },
  ];
}
