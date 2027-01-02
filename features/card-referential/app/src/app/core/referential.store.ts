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
import { errorMessage } from './utils';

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
  readonly artistsLoaded = signal(false);
  readonly artistsError = signal<string | null>(null);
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
      this.error.set(errorMessage(err));
      this.status.set('error');
    }
  }

  async ensureReferentialsLoaded(): Promise<void> {
    if (!this.configured()) return;
    if (this.referentialsLoaded() && this.artistsLoaded()) return;
    if (this.referentialsInFlight) return this.referentialsInFlight;

    this.referentialsInFlight = (async () => {
      const needRefs = !this.referentialsLoaded();
      const needArtists = !this.artistsLoaded();
      const [refsResult, artsResult] = await Promise.allSettled([
        needRefs ? this.api.getReferentials() : Promise.resolve(null),
        needArtists ? this.api.getArtists() : Promise.resolve(null),
      ]);

      if (refsResult.status === 'fulfilled' && refsResult.value) {
        this.referentials.set(refsResult.value);
        this.referentialsLoaded.set(true);
      }
      if (artsResult.status === 'fulfilled' && artsResult.value) {
        this.artists.set(artsResult.value.artists ?? []);
        this.mapCreditMembers(artsResult.value.creditMembers ?? []);
        this.artistsError.set(null);
        this.artistsLoaded.set(true);
      } else if (artsResult.status === 'rejected') {
        this.artistsError.set(errorMessage(artsResult.reason));
      }

      if (refsResult.status === 'rejected') {
        throw refsResult.reason;
      }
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
    this.referentialsLoaded.set(true);
  }

  async reloadArtists(): Promise<void> {
    try {
      const arts = await this.api.getArtists();
      this.artists.set(arts.artists ?? []);
      this.mapCreditMembers(arts.creditMembers ?? []);
      this.artistsError.set(null);
      this.artistsLoaded.set(true);
    } catch (err) {
      this.artistsError.set(errorMessage(err));
      throw err;
    }
  }

  setByRef(ref: string | null | undefined): CardSet | null {
    if (!ref) return null;
    return this.referentials()?.sets.find((s) => s.reference === ref) ?? null;
  }

  setName(ref: string | null | undefined): string {
    return this.refLabel(this.referentials()?.sets, ref);
  }

  factionName(ref: string | null | undefined): string {
    return this.refLabel(this.referentials()?.factions, ref);
  }

  cardTypeName(ref: string | null | undefined): string {
    return this.refLabel(this.referentials()?.cardTypes, ref);
  }

  subTypeName(ref: string | null | undefined): string {
    return this.refLabel(this.referentials()?.cardSubTypes, ref);
  }

  rarityName(ref: string | null | undefined): string {
    return this.refLabel(this.referentials()?.rarities, ref);
  }

  refLabel(
    list: readonly { reference: string; name?: Record<string, string> }[] | undefined | null,
    ref: string | null | undefined,
  ): string {
    if (!ref) return '';
    const entry = list?.find((x) => x.reference === ref);
    return entry ? localizedValue(entry.name, this.uiLang()) || ref : ref;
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
