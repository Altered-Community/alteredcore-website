import type { AdminContext, ChangeCategory } from '../../core/models';

export const HISTORY_CATEGORIES: readonly ChangeCategory[] = [
  'form',
  'rewording',
  'correction',
  'balancing',
];

export function domainLabel(domain: string): string {
  switch (domain) {
    case 'cards':
      return $localize`:@@cardref.history.domainCards:Cartes`;
    case 'effects':
      return $localize`:@@cardref.history.domainEffects:Effets & Rappels`;
    case 'catalog':
      return $localize`:@@cardref.history.domainCatalog:Catalogue`;
    case 'lore_rulings':
      return $localize`:@@cardref.history.domainLoreRulings:Lore & Q&R`;
    case 'formats_banlists':
      return $localize`:@@cardref.history.domainFormatsBanlists:Formats & Banlists`;
    case 'lore':
      return $localize`:@@cardref.history.domainLore:Lore`;
    case 'rulings':
      return $localize`:@@cardref.history.domainRulings:Q&R`;
    case 'banlists':
      return $localize`:@@cardref.history.domainBanlists:Banlists`;
    case 'formats':
      return $localize`:@@cardref.history.domainFormats:Formats`;
    default:
      return domain;
  }
}

export function domainSectionLabel(domain: string): string {
  return domainLabel(domain);
}

export function levelLabel(level: 1 | 2 | 3 | null): string {
  switch (level) {
    case 1:
      return $localize`:@@cardref.history.level1Short:Niv. 1 · Famille`;
    case 2:
      return $localize`:@@cardref.history.level2Short:Niv. 2 · Variante`;
    case 3:
      return $localize`:@@cardref.history.level3Short:Niv. 3 · Édition`;
    default:
      return '';
  }
}

export function categoryLabel(cat: string | null): string {
  switch (cat) {
    case 'form':
      return $localize`:@@cardref.category.form:Forme`;
    case 'rewording':
      return $localize`:@@cardref.category.rewording:Reformulation`;
    case 'correction':
      return $localize`:@@cardref.category.correction:Correction`;
    case 'balancing':
      return $localize`:@@cardref.category.balancing:Équilibrage`;
    default:
      return '';
  }
}

export function operationLabel(op: string): string {
  switch (op) {
    case 'create':
      return $localize`:@@cardref.history.opCreate:Création`;
    case 'delete':
      return $localize`:@@cardref.history.opDelete:Suppression`;
    default:
      return $localize`:@@cardref.history.opUpdate:Modification`;
  }
}

export function hasDomainEditPerm(sections: AdminContext['sections'] | undefined, domain: string): boolean {
  if (!sections) return false;
  switch (domain) {
    case 'cards':
      return !!sections.cards?.canEdit;
    case 'effects':
      return !!sections.effects?.canEdit;
    case 'catalog':
      return !!sections.catalog?.canEdit;
    case 'lore':
      return !!sections.lore?.canEdit;
    case 'rulings':
      return !!sections.rulings?.canEdit;
    case 'banlists':
      return !!sections.banlists?.canEdit;
    case 'formats':
      return !!sections.formats?.canEdit;
    default:
      return false;
  }
}
