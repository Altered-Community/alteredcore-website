export function entityLabel(entityType: string): string {
  switch (entityType) {
    case 'cardFamily':
      return $localize`:@@entity.cardFamily:Famille de cartes`;
    case 'print':
      return $localize`:@@entity.print:Édition`;
    case 'uniquePrint':
      return $localize`:@@entity.uniquePrint:Unique`;
    case 'printEffects':
      return $localize`:@@entity.printEffects:Capacités`;
    case 'effectFragment':
      return $localize`:@@entity.effectFragment:Fragment d’effet`;
    case 'keyword':
      return $localize`:@@entity.keyword:Mot-clé`;
    case 'reminder':
      return $localize`:@@entity.reminder:Rappel`;
    case 'fragmentReminder':
      return $localize`:@@entity.fragmentReminder:Lien fragment/rappel`;
    case 'effectDecomposition':
      return $localize`:@@entity.effectDecomposition:Décomposition d’effet`;
    case 'organization':
      return $localize`:@@entity.organization:Organisation`;
    case 'set':
      return $localize`:@@entity.set:Extension`;
    case 'artist':
      return $localize`:@@entity.artist:Artiste`;
    case 'loreStory':
      return $localize`:@@entity.loreStory:Récit`;
    case 'ruling':
      return $localize`:@@entity.ruling:Q&R`;
    case 'format':
      return $localize`:@@entity.format:Format`;
    case 'banlist':
      return $localize`:@@entity.banlist:Banlist`;
    case 'banlistGroup':
      return $localize`:@@entity.banlistGroup:Groupe de banlists`;
    case 'formatSeason':
      return $localize`:@@entity.formatSeason:Saison`;
    case 'uniqueAllowlist':
      return $localize`:@@entity.uniqueAllowlist:Pool d’uniques`;
    case 'erratum':
      return $localize`:@@entity.erratum:Erratum`;
    default:
      return entityType;
  }
}
