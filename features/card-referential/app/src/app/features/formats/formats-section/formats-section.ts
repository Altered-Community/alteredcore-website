import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  formatsPublishOutcome,
  safeHttpUrl,
  seasonActivationOutcome,
  seasonOptions,
  unpublishedPools,
  type SeasonOption,
} from '../../../core/formats-helpers';
import type {
  AllowlistEntry,
  DeckfmtPlan,
  DeckfmtPublication,
  FormatEntry,
  FormatsDocument,
  FormatsPublication,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';

@Component({
  selector: 'ac-formats-section',
  imports: [AcIcon, DatePipe, ReferentialHeaderActions],
  templateUrl: './formats-section.html',
})
export class FormatsSection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.formats?.canEdit);

  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly outcome = signal<{ tone: 'neutral' | 'success' | 'warning'; text: string; url?: string | null } | null>(null);

  protected readonly doc = signal<FormatsDocument | null>(null);
  protected readonly allowlists = signal<AllowlistEntry[] | null>(null);
  protected readonly allowlistsError = signal<string | null>(null);
  protected readonly plan = signal<DeckfmtPlan | null>(null);
  protected readonly planError = signal<string | null>(null);
  protected readonly formatsPub = signal<FormatsPublication | null>(null);
  protected readonly deckfmtPub = signal<DeckfmtPublication | null>(null);
  protected readonly seasonChoices = signal<Record<string, string>>({});

  protected readonly formats = computed(() => this.doc()?.formats ?? []);
  protected readonly groups = computed(() => this.doc()?.banlistGroups ?? []);
  protected readonly groupLabelByCode = computed(() => {
    const map = new Map<string, string>();
    for (const g of this.groups()) {
      map.set(g.code, g.label || g.code);
    }
    return map;
  });
  protected readonly seasonalFormats = computed(() => this.formats().filter((f) => (f.seasons?.length ?? 0) > 0));
  protected readonly missingPools = computed(() =>
    this.allowlists() ? unpublishedPools(this.formats(), this.allowlists()!) : [],
  );
  protected readonly nextDeckfmt = computed(() => {
    const p = this.plan();
    return p ? `v${p.version ?? 0}.r${p.revision ?? 0}` : '';
  });

  constructor() {
    void this.releaseStatus.refresh();
    void this.loadAll();
  }

  protected safeUrl(url: string | null | undefined): string | null {
    return safeHttpUrl(url);
  }

  protected groupLabel(code: string | null | undefined): string {
    if (!code) return '';
    return this.groupLabelByCode().get(code) ?? code;
  }

  protected optionsFor(format: FormatEntry): SeasonOption[] {
    return this.allowlists() ? seasonOptions(format, this.allowlists()!) : [];
  }

  protected currentSeasonOption(format: FormatEntry): SeasonOption | null {
    return this.optionsFor(format).find((o) => o.current) ?? null;
  }

  protected selectedSeason(format: FormatEntry): string {
    const chosen = this.seasonChoices()[format.code];
    if (chosen) return chosen;
    const opts = this.optionsFor(format);
    return opts.find((o) => o.current)?.code ?? opts.at(-1)?.code ?? '';
  }

  protected setSelectedSeason(formatCode: string, seasonCode: string): void {
    this.seasonChoices.update((cur) => ({ ...cur, [formatCode]: seasonCode }));
  }

  protected pubBadgeClass(upToDate: boolean, everPublished: boolean): string {
    if (upToDate) return 'ac-badge ac-badge--green';
    return everPublished ? 'ac-badge ac-badge--orange' : 'ac-badge ac-badge--red';
  }

  protected pubBadgeLabel(upToDate: boolean, everPublished: boolean): string {
    if (upToDate) return $localize`:@@formats.pubUpToDate:À jour`;
    return everPublished
      ? $localize`:@@formats.pubPending:Modifications non publiées`
      : $localize`:@@formats.pubNever:Jamais publié`;
  }

  protected async publishFormats(): Promise<void> {
    if (this.busy() || !this.canEdit()) return;
    const ok = await this.confirm.ask({
      title: $localize`:@@formats.publishConfirmTitle:Publier les formats et banlists ?`,
      message: $localize`:@@formats.publishConfirmText:deck-formats.json est remplacé dans le bucket public (l'ancien est gardé sous history/) et DeckApi le recharge : les decks des formats dont les règles ont changé sont revalidés. Rien n'est écrit si rien n'a changé.`,
      confirmLabel: $localize`:@@formats.publishBtn:Publier les formats`,
    });
    if (!ok) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.publishFormats();
      this.outcome.set(formatsPublishOutcome(res));
      await this.loadAll();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async activateSeason(format: FormatEntry): Promise<void> {
    const season = this.selectedSeason(format);
    if (!season || this.busy() || !this.canEdit()) return;
    const label = format.label || format.code;
    const ok = await this.confirm.ask({
      title: $localize`:@@formats.seasonConfirmTitle:Activer cette saison ?`,
      message: $localize`:@@formats.seasonConfirmText:La saison courante de ${label}:format: est changée dans CardApi (l'ancienne s'arrête maintenant) et DeckApi bascule.`,
      confirmLabel: $localize`:@@formats.seasonActivate:Activer la saison`,
    });
    if (!ok) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.activateSeason(format.code, season);
      this.outcome.set(seasonActivationOutcome(res));
      await this.loadAll();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async publishDeckfmt(): Promise<void> {
    const p = this.plan();
    if (!p || this.busy() || !this.canEdit()) return;
    const next = this.nextDeckfmt();
    const isNone = (p.kind ?? 'none') === 'none';
    const ok = await this.confirm.ask({
      title: $localize`:@@deckfmt.publishConfirmTitle:Publier les tables Deckfmt ?`,
      message: isNone
        ? $localize`:@@deckfmt.publishConfirmNone:Les tables Deckfmt existantes sont republiées dans le manifest (version ${next}:next:).`
        : $localize`:@@deckfmt.publishConfirmNew:Une nouvelle table ${next}:next: est créée et publiée dans le manifest Deckfmt.`,
      confirmLabel: $localize`:@@deckfmt.publishBtn:Publier Deckfmt`,
    });
    if (!ok) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.publishDeckfmt();
      const tables = res.manifest?.versions?.length ?? 0;
      const latest = res.manifest?.latest ?? 0;
      const created = res.created ?? '';
      this.outcome.set({
        tone: 'success',
        text: created
          ? $localize`:@@deckfmt.publishedNew:Tables Deckfmt publiées : ${tables}:tables: table(s) dans le manifest, version ${latest}:latest:, nouvelle table ${created}:created:.`
          : $localize`:@@deckfmt.published:Tables Deckfmt publiées : ${tables}:tables: table(s) dans le manifest, version ${latest}:latest:.`,
        url: res.manifestUrl ?? null,
      });
      await this.loadAll();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }

  private async loadAll(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.allowlistsError.set(null);
    this.planError.set(null);
    const [formatsRes, allowRes, planRes, fPubRes, dPubRes] = await Promise.all([
      this.api.getFormats().catch((err: unknown) => {
        this.error.set(err instanceof Error ? err.message : String(err));
        return null;
      }),
      this.api.getAllowlists().catch((err: unknown) => {
        this.allowlistsError.set(err instanceof Error ? err.message : String(err));
        return null;
      }),
      this.api.getDeckfmtPlan().catch((err: unknown) => {
        this.planError.set(err instanceof Error ? err.message : String(err));
        return null;
      }),
      this.api.getFormatsPublication().catch(() => null),
      this.api.getDeckfmtPublication().catch(() => null),
    ]);
    if (formatsRes) this.doc.set(formatsRes);
    this.allowlists.set(allowRes);
    this.plan.set(planRes);
    this.formatsPub.set(fPubRes);
    this.deckfmtPub.set(dPubRes);
    this.loading.set(false);
  }
}
