import { Service, computed, inject, signal } from '@angular/core';
import { communitySetLogoUrl } from '../../../../../../shared/card-renderer/dist/index';
import { CardApiService } from './card-api.service';
import {
  localizedValue,
  type AdminContext,
  type ArtistEntry,
  type CardSet,
  type OrganizationEntry,
  type Referentials,
} from './models';

@Service()
export class ReferentialStore {
  private readonly api = inject(CardApiService);

  readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  readonly error = signal<string | null>(null);
  readonly context = signal<AdminContext | null>(null);
  readonly referentials = signal<Referentials | null>(null);
  readonly artists = signal<ArtistEntry[]>([]);
  readonly creditMembers = signal<Record<number, number[]>>({});
  readonly referentialsLoaded = signal(false);
  private referentialsInFlight: Promise<void> | null = null;

  readonly uiLang = computed<'en' | 'fr'>(() => this.context()?.lang ?? 'en');
  readonly configured = computed(() => this.context()?.configured ?? false);

  readonly sortedSets = computed<CardSet[]>(() => {
    const sets = this.referentials()?.sets ?? [];
    return [...sets].sort((a, b) => a.reference.localeCompare(b.reference));
  });

  readonly fanSets = computed<CardSet[]>(() => this.sortedSets().filter((s) => s.origin === 'FanContent'));

  readonly sortedOrganizations = computed<OrganizationEntry[]>(() => {
    const orgs = this.referentials()?.organizations ?? [];
    return [...orgs].sort((a, b) => a.reference.localeCompare(b.reference));
  });

  readonly sortedArtists = computed<ArtistEntry[]>(() =>
    [...this.artists()].sort((a, b) => a.nickName.localeCompare(b.nickName, undefined, { sensitivity: 'base' })),
  );

  async init(): Promise<void> {
    this.status.set('loading');
    this.error.set(null);
    try {
      const ctx = await this.api.getContext();
      this.context.set(ctx);
      this.status.set('ready');
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
      this.status.set('error');
    }
  }

  async ensureReferentialsLoaded(): Promise<void> {
    if (!this.configured() || this.referentialsLoaded()) return;
    if (this.referentialsInFlight) return this.referentialsInFlight;
    this.referentialsInFlight = (async () => {
      const [refs, arts] = await Promise.all([
        this.api.getReferentials(),
        this.api.getArtists().catch(() => ({ artists: [], creditMembers: [] })),
      ]);
      this.referentials.set(refs);
      this.artists.set(arts.artists ?? []);
      this.mapCreditMembers(arts.creditMembers ?? []);
      this.referentialsLoaded.set(true);
    })();
    try {
      await this.referentialsInFlight;
    } finally {
      this.referentialsInFlight = null;
    }
  }

  async reloadReferentials(): Promise<void> {
    const refs = await this.api.getReferentials();
    this.referentials.set(refs);
  }

  async reloadArtists(): Promise<void> {
    const arts = await this.api.getArtists();
    this.artists.set(arts.artists ?? []);
    this.mapCreditMembers(arts.creditMembers ?? []);
  }

  setByRef(ref: string | null | undefined): CardSet | null {
    if (!ref) return null;
    return this.referentials()?.sets.find((s) => s.reference === ref) ?? null;
  }

  setName(ref: string | null | undefined): string {
    if (!ref) return '';
    const s = this.setByRef(ref);
    return s ? localizedValue(s.name, this.uiLang()) || ref : ref;
  }

  factionName(ref: string | null | undefined): string {
    if (!ref) return '';
    const f = this.referentials()?.factions.find((x) => x.reference === ref);
    return f ? localizedValue(f.name, this.uiLang()) || ref : ref;
  }

  cardTypeName(ref: string | null | undefined): string {
    if (!ref) return '';
    const t = this.referentials()?.cardTypes.find((x) => x.reference === ref);
    return t ? localizedValue(t.name, this.uiLang()) || ref : ref;
  }

  subTypeName(ref: string | null | undefined): string {
    if (!ref) return '';
    const t = this.referentials()?.cardSubTypes.find((x) => x.reference === ref);
    return t ? localizedValue(t.name, this.uiLang()) || ref : ref;
  }

  rarityName(ref: string | null | undefined): string {
    if (!ref) return '';
    const r = this.referentials()?.rarities.find((x) => x.reference === ref);
    return r ? localizedValue(r.name, this.uiLang()) || ref : ref;
  }

  artistName(id: number | null | undefined): string {
    if (!id) return '';
    return this.artists().find((a) => a.id === id)?.nickName ?? `#${id}`;
  }

  setLogoUrl(set: CardSet | null | undefined): string | null {
    const ctx = this.context();
    const cdnUrl = ctx?.cdnUrl?.trim();
    const communityCdnUrl = ctx?.communityCdnUrl?.trim();
    if (!cdnUrl && !communityCdnUrl) return null;
    return communitySetLogoUrl(set, { cdnUrl, communityCdnUrl });
  }

  private mapCreditMembers(rows: { creditArtistId: number; memberArtistId: number }[]): void {
    const map: Record<number, number[]> = {};
    for (const r of rows) {
      map[r.creditArtistId] ??= [];
      map[r.creditArtistId].push(r.memberArtistId);
    }
    this.creditMembers.set(map);
  }
}
