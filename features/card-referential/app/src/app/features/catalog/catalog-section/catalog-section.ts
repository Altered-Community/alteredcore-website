import { Component, computed, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  CARD_LOCALES,
  localizedValue,
  type ArtistEntry,
  type CardLocale,
  type CardSet,
  type OrganizationEntry,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

type CatalogTab = 'sets' | 'organizations' | 'artists';

@Component({
  selector: 'ac-catalog-section',
  imports: [AcIcon, ReferentialHeaderActions],
  templateUrl: './catalog-section.html',
  styleUrl: './catalog-section.scss',
})
export class CatalogSection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly toast = inject(ToastService);

  protected readonly locales = CARD_LOCALES;
  protected readonly activeTab = signal<CatalogTab>('sets');
  protected readonly saving = signal(false);

  // Sets state
  protected readonly editingSet = signal<CardSet | null>(null);
  protected readonly creatingSet = signal(false);
  protected readonly setRef = signal('');
  protected readonly setOrigin = signal<'Official' | 'FanContent'>('FanContent');
  protected readonly setOrg = signal('REUNION');
  protected readonly setIsBase = signal(false);
  protected readonly setNames = signal<Record<string, string>>({});
  protected readonly setReason = signal('');
  protected readonly logoUploading = signal(false);

  // Organizations state
  protected readonly editingOrg = signal<OrganizationEntry | null>(null);
  protected readonly creatingOrg = signal(false);
  protected readonly orgRef = signal('');
  protected readonly orgName = signal('');
  protected readonly orgReason = signal('');

  // Artists state
  protected readonly artistQuery = signal('');
  protected readonly editingArtist = signal<ArtistEntry | null>(null);
  protected readonly creatingArtist = signal(false);
  protected readonly artistNick = signal('');
  protected readonly artistMembers = signal<number[]>([]);
  protected readonly artistReason = signal('');

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.catalog.canEdit);

  constructor() {
    void this.store.ensureReferentialsLoaded();
    void this.releaseStatus.refresh();
  }

  protected readonly filteredArtists = computed(() => {
    const q = this.artistQuery().trim().toLowerCase();
    const list = this.store.sortedArtists();
    if (!q) return list;
    return list.filter((a) => a.nickName.toLowerCase().includes(q) || String(a.id) === q);
  });

  protected setDisplayName(s: CardSet): string {
    return localizedValue(s.name, this.store.uiLang()) || s.reference;
  }

  protected openNewSet(): void {
    this.editingSet.set(null);
    this.creatingSet.set(true);
    this.setRef.set('');
    this.setOrigin.set('FanContent');
    this.setOrg.set(this.store.sortedOrganizations().find((o) => o.reference !== 'EQUINOX')?.reference ?? 'REUNION');
    this.setIsBase.set(false);
    this.setNames.set({ en_US: '' });
    this.setReason.set('');
  }

  protected openEditSet(s: CardSet): void {
    this.creatingSet.set(false);
    this.editingSet.set(s);
    this.setRef.set(s.reference);
    this.setOrigin.set(s.origin);
    this.setOrg.set(s.organizationReference);
    this.setIsBase.set(s.isBaseSet);
    this.setNames.set({ ...(s.name ?? {}) });
    this.setReason.set('');
  }

  protected setSetNameLoc(loc: CardLocale, val: string): void {
    this.setNames.update((m) => ({ ...m, [loc]: val }));
  }

  protected async saveSet(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    const en = (this.setNames()['en_US'] ?? '').trim();
    if (!en) {
      this.toast.show($localize`:@@create.errEnName:Le nom anglais (en_US) est obligatoire.`, 'danger');
      return;
    }
    this.saving.set(true);
    try {
      const cleanNames: Record<string, string> = {};
      for (const loc of CARD_LOCALES) {
        const v = (this.setNames()[loc] ?? '').trim();
        if (v) cleanNames[loc] = v;
      }
      if (this.creatingSet()) {
        await this.api.createSet({
          reference: this.setRef().trim().toUpperCase(),
          origin: this.setOrigin(),
          organizationReference: this.setOrg(),
          isBaseSet: this.setIsBase(),
          name: cleanNames,
          reason: this.setReason().trim() || null,
        });
        this.toast.show($localize`:@@catalog.setCreated:Extension créée.`);
      } else {
        const cur = this.editingSet();
        if (cur) {
          await this.api.patchSet(cur.reference, {
            origin: this.setOrigin(),
            organizationReference: this.setOrg(),
            isBaseSet: this.setIsBase(),
            name: cleanNames,
            reason: this.setReason().trim() || null,
          });
          this.toast.show($localize`:@@catalog.setSaved:Extension mise à jour.`);
        }
      }
      await this.store.reloadReferentials();
      void this.releaseStatus.refresh();
      this.creatingSet.set(false);
      this.editingSet.set(null);
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.saving.set(false);
    }
  }

  protected async onLogoSelected(event: Event): Promise<void> {
    const s = this.editingSet();
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    if (!s || !file || this.logoUploading() || !this.canEdit()) return;
    this.logoUploading.set(true);
    try {
      await this.api.uploadSetLogo(s.reference, file, this.setReason().trim() || undefined);
      await this.store.reloadReferentials();
      void this.releaseStatus.refresh();
      const refreshed = this.store.setByRef(s.reference);
      if (refreshed) this.editingSet.set(refreshed);
      this.toast.show($localize`:@@catalog.logoUploaded:Logo d’extension mis à jour.`);
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.logoUploading.set(false);
    }
  }

  protected openNewOrg(): void {
    this.editingOrg.set(null);
    this.creatingOrg.set(true);
    this.orgRef.set('');
    this.orgName.set('');
    this.orgReason.set('');
  }

  protected openEditOrg(o: OrganizationEntry): void {
    this.creatingOrg.set(false);
    this.editingOrg.set(o);
    this.orgRef.set(o.reference);
    this.orgName.set(o.name);
    this.orgReason.set('');
  }

  protected async saveOrg(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    this.saving.set(true);
    try {
      if (this.creatingOrg()) {
        await this.api.createOrganization({
          reference: this.orgRef().trim().toUpperCase(),
          name: this.orgName().trim(),
          reason: this.orgReason().trim() || null,
        });
        this.toast.show($localize`:@@catalog.orgCreated:Organisation créée.`);
      } else {
        const cur = this.editingOrg();
        if (cur) {
          await this.api.patchOrganization(cur.reference, {
            name: this.orgName().trim(),
            reason: this.orgReason().trim() || null,
          });
          this.toast.show($localize`:@@catalog.orgSaved:Organisation mise à jour.`);
        }
      }
      await this.store.reloadReferentials();
      void this.releaseStatus.refresh();
      this.creatingOrg.set(false);
      this.editingOrg.set(null);
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.saving.set(false);
    }
  }

  protected openNewArtist(): void {
    this.editingArtist.set(null);
    this.creatingArtist.set(true);
    this.artistNick.set('');
    this.artistMembers.set([]);
    this.artistReason.set('');
  }

  protected openEditArtist(a: ArtistEntry): void {
    this.creatingArtist.set(false);
    this.editingArtist.set(a);
    this.artistNick.set(a.nickName);
    this.artistMembers.set([...(this.store.creditMembers()[a.id] ?? [])]);
    this.artistReason.set('');
  }

  protected toggleArtistMember(id: number): void {
    this.artistMembers.update((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  protected async saveArtist(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    this.saving.set(true);
    try {
      if (this.creatingArtist()) {
        await this.api.createArtist({
          nickName: this.artistNick().trim(),
          memberIds: this.artistMembers(),
          reason: this.artistReason().trim() || null,
        });
        this.toast.show($localize`:@@catalog.artistCreated:Artiste créé.`);
      } else {
        const cur = this.editingArtist();
        if (cur) {
          await this.api.patchArtist(cur.id, {
            nickName: this.artistNick().trim(),
            memberIds: this.artistMembers(),
            reason: this.artistReason().trim() || null,
          });
          this.toast.show($localize`:@@catalog.artistSaved:Artiste mis à jour.`);
        }
      }
      await this.store.reloadArtists();
      void this.releaseStatus.refresh();
      this.creatingArtist.set(false);
      this.editingArtist.set(null);
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.saving.set(false);
    }
  }
}
