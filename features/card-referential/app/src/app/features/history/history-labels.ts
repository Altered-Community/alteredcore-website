import type { AdminContext } from '../../core/models';

export function domainLabel(domain: string): string {
  switch (domain) {
    case 'cards':
      return $localize`:@@history.domainCards:Cartes`;
    case 'effects':
      return $localize`:@@history.domainEffects:Effets & Rappels`;
    case 'catalog':
      return $localize`:@@history.domainCatalog:Catalogue`;
    case 'lore_rulings':
      return $localize`:@@history.domainLoreRulings:Lore & Q&R`;
    case 'formats_banlists':
      return $localize`:@@history.domainFormatsBanlists:Formats & Banlists`;
    default:
      return domain;
  }
}

export function levelLabel(level: 1 | 2 | 3 | null): string {
  switch (level) {
    case 1:
      return $localize`:@@history.level1Short:Niv. 1 · Famille`;
    case 2:
      return $localize`:@@history.level2Short:Niv. 2 · Variante`;
    case 3:
      return $localize`:@@history.level3Short:Niv. 3 · Édition`;
    default:
      return '';
  }
}

export function categoryLabel(cat: string | null): string {
  switch (cat) {
    case 'form':
      return $localize`:@@category.form:Forme`;
    case 'rewording':
      return $localize`:@@category.rewording:Reformulation`;
    case 'correction':
      return $localize`:@@category.correction:Correction`;
    case 'balancing':
      return $localize`:@@category.balancing:Équilibrage`;
    default:
      return '';
  }
}

export function operationLabel(op: string): string {
  switch (op) {
    case 'create':
      return $localize`:@@history.opCreate:Création`;
    case 'delete':
      return $localize`:@@history.opDelete:Suppression`;
    default:
      return $localize`:@@history.opUpdate:Modification`;
  }
}

export function domainSectionLabel(domain: string): string {
  switch (domain) {
    case 'cards':
      return $localize`:@@history.domainCards:Cartes`;
    case 'effects':
      return $localize`:@@history.domainEffects:Effets & Rappels`;
    case 'catalog':
      return $localize`:@@history.domainCatalog:Catalogue`;
    case 'lore':
      return $localize`:@@history.domainLore:Lore`;
    case 'rulings':
      return $localize`:@@history.domainRulings:Q&R`;
    case 'banlists':
      return $localize`:@@history.domainBanlists:Banlists`;
    case 'formats':
      return $localize`:@@history.domainFormats:Formats`;
    default:
      return domain;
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

export function hasSectionEditPerm(sections: AdminContext['sections'] | undefined, sectionSlug: string): boolean {
  if (!sections) return false;
  switch (sectionSlug) {
    case 'cardref-cards':
      return !!sections.cards?.canEdit;
    case 'cardref-effects':
      return !!sections.effects?.canEdit;
    case 'cardref-catalog':
      return !!sections.catalog?.canEdit;
    case 'cardref-lore':
      return !!sections.lore?.canEdit;
    case 'cardref-rulings':
      return !!sections.rulings?.canEdit;
    case 'cardref-banlists':
      return !!sections.banlists?.canEdit;
    case 'cardref-formats':
      return !!sections.formats?.canEdit;
    default:
      return false;
  }
}
