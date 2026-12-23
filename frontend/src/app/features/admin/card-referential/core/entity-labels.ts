export function entityLabel(entityType: string): string {
  switch (entityType) {
    case 'cardFamily':
      return $localize`:@@cardref.entity.cardFamily:Famille de cartes`;
    case 'print':
      return $localize`:@@cardref.entity.print:Édition`;
    case 'uniquePrint':
      return $localize`:@@cardref.entity.uniquePrint:Unique`;
    case 'printEffects':
      return $localize`:@@cardref.entity.printEffects:Capacités`;
    case 'effectFragment':
      return $localize`:@@cardref.entity.effectFragment:Fragment d’effet`;
    case 'keyword':
      return $localize`:@@cardref.entity.keyword:Mot-clé`;
    case 'reminder':
      return $localize`:@@cardref.entity.reminder:Rappel`;
    case 'fragmentReminder':
      return $localize`:@@cardref.entity.fragmentReminder:Lien fragment/rappel`;
    case 'effectDecomposition':
      return $localize`:@@cardref.entity.effectDecomposition:Décomposition d’effet`;
    case 'organization':
      return $localize`:@@cardref.entity.organization:Organisation`;
    case 'set':
      return $localize`:@@cardref.entity.set:Extension`;
    case 'artist':
      return $localize`:@@cardref.entity.artist:Artiste`;
    case 'loreStory':
      return $localize`:@@cardref.entity.loreStory:Récit`;
    case 'ruling':
      return $localize`:@@cardref.entity.ruling:Q&R`;
    case 'format':
      return $localize`:@@cardref.entity.format:Format`;
    case 'banlist':
      return $localize`:@@cardref.entity.banlist:Banlist`;
    case 'banlistGroup':
      return $localize`:@@cardref.entity.banlistGroup:Groupe de banlists`;
    case 'formatSeason':
      return $localize`:@@cardref.entity.formatSeason:Saison`;
    case 'uniqueAllowlist':
      return $localize`:@@cardref.entity.uniqueAllowlist:Pool d’uniques`;
    case 'erratum':
      return $localize`:@@cardref.entity.erratum:Erratum`;
    default:
      return entityType;
  }
}
