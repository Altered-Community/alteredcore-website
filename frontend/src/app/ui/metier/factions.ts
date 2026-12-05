import { FACTION_OPTIONS } from '../../features/shared/domain/card-filters';
import { factionIconSrc } from '../../core/assets';

export const FACTIONS = FACTION_OPTIONS.map((f) => ({ ...f, color: `var(--ac-faction-${f.name.toLowerCase()})`, icon: factionIconSrc(f.code) }));

export function factionColor(code: string | null | undefined): string {
  return FACTIONS.find((f) => f.code === code)?.color ?? 'var(--ac-color-text-2)';
}

export function factionName(code: string | null | undefined): string {
  return FACTIONS.find((f) => f.code === code)?.name ?? '';
}
