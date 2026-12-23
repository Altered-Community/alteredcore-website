import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  formatsPublishOutcome,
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
import { errorMessage, formatDate, safeHttpUrl, selectValue } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '@ac/ui/icon';
import { PublicationBadge } from '../../../ui/publication-badge/publication-badge';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';

export interface SeasonViewModel {
  options: SeasonOption[];
  reversed: SeasonOption[];
  current: SeasonOption | null;
  selected: string;
  selectedOption: SeasonOption | null;
}

@Component({
  selector: 'ac-formats-section',
  imports: [AcIcon, PublicationBadge, ReferentialHeaderActions],
  templateUrl: './formats-section.html',
  styleUrl: './formats-section.scss',
})
export class FormatsSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  protected readonly selectValue = selectValue;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections?.formats?.canEdit);

  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly busyAction = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly outcome = signal<{ tone: 'neutral' | 'success' | 'warning'; text: string; url?: string | null } | null>(null);

  protected readonly doc = signal<FormatsDocument | null>(null);
  protected readonly allowlists = signal<AllowlistEntry[] | null>(null);
  protected readonly allowlistsError = signal<string | null>(null);
  protected readonly plan = signal<DeckfmtPlan | null>(null);
  protected readonly planError = signal<string | null>(null);
  protected readonly formatsPub = signal<FormatsPublication | null>(null);
  protected readonly formatsPubError = signal<string | null>(null);
  protected readonly deckfmtPub = signal<DeckfmtPublication | null>(null);
  protected readonly deckfmtPubError = signal<string | null>(null);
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
  protected readonly seasonViews = computed(() => {
    const lists = this.allowlists();
    const choices = this.seasonChoices();
    const map = new Map<string, SeasonViewModel>();
    if (!lists) return map;
    for (const f of this.seasonalFormats()) {
      const options = seasonOptions(f, lists);
      const reversed = [...options].reverse();
      const current = options.find((o) => o.current) ?? null;
      const chosen = choices[f.code];
      const selected =
        (chosen && options.some((o) => o.code === chosen) ? chosen : undefined) ??
        (current?.published ? current.code : undefined) ??
        reversed.find((o) => o.published)?.code ??
        '';
      const selectedOption = options.find((o) => o.code === selected) ?? null;
      map.set(f.code, { options, reversed, current, selected, selectedOption });
    }
    return map;
  });
  protected readonly missingPools = computed(() => {
    const lists = this.allowlists();
    return lists ? unpublishedPools(this.formats(), lists) : [];
  });
  protected readonly nextDeckfmt = computed(() => {
    const p = this.plan();
    return p ? `v${p.version ?? 0}.r${p.revision ?? 0}` : '';
  });

  private reqSeq = 0;
  private destroyed = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
    });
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

  protected seasonView(formatCode: string): SeasonViewModel | null {
    return this.seasonViews().get(formatCode) ?? null;
  }

  protected setSelectedSeason(formatCode: string, seasonCode: string): void {
    this.seasonChoices.update((cur) => ({ ...cur, [formatCode]: seasonCode }));
  }

  protected formatDate(iso: string | null | undefined): string {
    return formatDate(iso, this.store.uiLang());
  }

  protected async publishFormats(): Promise<void> {
    if (this.busy() || !this.canEdit() || this.allowlistsError() || this.missingPools().length > 0) return;
    const ok = await this.confirm.ask({
      title: $localize`:@@cardref.formats.publishConfirmTitle:Publier les formats et banlists ?`,
      message: $localize`:@@cardref.formats.publishConfirmText:deck-formats.json est remplacé dans le bucket public (l'ancien est gardé sous history/) et DeckApi le recharge : les decks des formats dont les règles ont changé sont revalidés. Rien n'est écrit si rien n'a changé.`,
      confirmLabel: $localize`:@@cardref.formats.publishBtn:Publier les formats`,
    });
    if (!ok || this.destroyed || !this.canEdit() || this.allowlistsError() || this.missingPools().length > 0) return;
    this.busy.set(true);
    this.busyAction.set('formats');
    this.error.set(null);
    this.outcome.set(null);
    try {
      const res = await this.api.publishFormats();
      if (!this.destroyed) {
        this.outcome.set(formatsPublishOutcome(res));
        await this.loadAll();
      }
    } catch (err) {
      if (!this.destroyed) this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
      this.busyAction.set(null);
    }
  }

  protected async activateSeason(format: FormatEntry): Promise<void> {
    const vm = this.seasonView(format.code);
    const opt = vm?.selectedOption ?? null;
    if (!opt || !opt.published || this.busy() || !this.canEdit()) return;
    const season = opt.code;
    const label = format.label || format.code;
    const ok = await this.confirm.ask({
      title: $localize`:@@cardref.formats.seasonConfirmTitle:Activer cette saison ?`,
      message: $localize`:@@cardref.formats.seasonConfirmText:La saison courante de ${label}:format: est changée dans CardApi (l'ancienne s'arrête maintenant) et DeckApi bascule.`,
      confirmLabel: $localize`:@@cardref.formats.seasonActivate:Activer la saison`,
    });
    if (!ok || this.destroyed || !this.canEdit()) return;
    this.busy.set(true);
    this.busyAction.set(`season:${format.code}`);
    this.error.set(null);
    this.outcome.set(null);
    try {
      const res = await this.api.activateSeason(format.code, season);
      if (!this.destroyed) {
        this.outcome.set(seasonActivationOutcome(res));
        await this.loadAll();
      }
    } catch (err) {
      if (!this.destroyed) this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
      this.busyAction.set(null);
    }
  }

  protected async publishDeckfmt(): Promise<void> {
    const p = this.plan();
    if (!p || this.busy() || !this.canEdit()) return;
    const next = this.nextDeckfmt();
    const isNone = (p.kind ?? 'none') === 'none';
    const ok = await this.confirm.ask({
      title: $localize`:@@cardref.deckfmt.publishConfirmTitle:Publier les tables Deckfmt ?`,
      message: isNone
        ? $localize`:@@cardref.deckfmt.publishConfirmNone:Les tables Deckfmt existantes sont republiées dans le manifest (version ${next}:next:).`
        : $localize`:@@cardref.deckfmt.publishConfirmNew:Une nouvelle table ${next}:next: est créée et publiée dans le manifest Deckfmt.`,
      confirmLabel: $localize`:@@cardref.deckfmt.publishBtn:Publier Deckfmt`,
    });
    if (!ok || this.destroyed || !this.canEdit()) return;
    this.busy.set(true);
    this.busyAction.set('deckfmt');
    this.error.set(null);
    this.outcome.set(null);
    try {
      const res = await this.api.publishDeckfmt();
      if (!this.destroyed) {
        const tables = res.manifest?.versions?.length ?? 0;
        const latest = res.manifest?.latest ?? 0;
        const created = res.created ?? '';
        this.outcome.set({
          tone: 'success',
          text: created
            ? $localize`:@@cardref.deckfmt.publishedNew:Tables Deckfmt publiées : ${tables}:tables: table(s) dans le manifest, version ${latest}:latest:, nouvelle table ${created}:created:.`
            : $localize`:@@cardref.deckfmt.published:Tables Deckfmt publiées : ${tables}:tables: table(s) dans le manifest, version ${latest}:latest:.`,
          url: res.manifestUrl ?? null,
        });
        await this.loadAll();
      }
    } catch (err) {
      if (!this.destroyed) this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
      this.busyAction.set(null);
    }
  }

  private async loadAll(): Promise<void> {
    const seq = ++this.reqSeq;
    this.loading.set(true);
    this.error.set(null);
    this.allowlistsError.set(null);
    this.planError.set(null);
    this.formatsPubError.set(null);
    this.deckfmtPubError.set(null);
    let errMsg: string | null = null;
    let allowErrMsg: string | null = null;
    let planErrMsg: string | null = null;
    let fPubErrMsg: string | null = null;
    let dPubErrMsg: string | null = null;
    const [formatsRes, allowRes, planRes, fPubRes, dPubRes] = await Promise.all([
      this.api.getFormats().catch((err: unknown) => {
        errMsg = errorMessage(err);
        return null;
      }),
      this.api.getAllowlists().catch((err: unknown) => {
        allowErrMsg = errorMessage(err);
        return null;
      }),
      this.api.getDeckfmtPlan().catch((err: unknown) => {
        planErrMsg = errorMessage(err);
        return null;
      }),
      this.api.getFormatsPublication().catch((err: unknown) => {
        fPubErrMsg = errorMessage(err);
        return null;
      }),
      this.api.getDeckfmtPublication().catch((err: unknown) => {
        dPubErrMsg = errorMessage(err);
        return null;
      }),
    ]);
    if (seq !== this.reqSeq || this.destroyed) return;
    if (errMsg) this.error.set(errMsg);
    if (allowErrMsg) this.allowlistsError.set(allowErrMsg);
    if (planErrMsg) this.planError.set(planErrMsg);
    if (fPubErrMsg) this.formatsPubError.set(fPubErrMsg);
    if (dPubErrMsg) this.deckfmtPubError.set(dPubErrMsg);
    if (formatsRes) this.doc.set(formatsRes);
    this.allowlists.set(allowRes);
    this.plan.set(planRes);
    this.formatsPub.set(fPubRes);
    this.deckfmtPub.set(dPubRes);
    this.loading.set(false);
  }
}
