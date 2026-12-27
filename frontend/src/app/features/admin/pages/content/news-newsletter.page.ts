import { UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { extractApiError } from '../../../../core/http/api-error';
import { safeHttpUrl } from '../../../../core/http/safe-url';
import { uiLocale } from '../../../../core/i18n/locale-state';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type {
  AdminNewsNewsletterResponse,
  AdminNewsNewsletterSaveResponse,
} from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-news-newsletter-page',
  imports: [RouterLink, UpperCasePipe, AcButton, AcIcon, AdminPageHeader],
  templateUrl: './news-newsletter.page.html',
  styleUrl: './news-newsletter.page.scss',
})
export class AdminNewsNewsletterPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private loadSeq = 0;

  protected readonly id = signal<number>(0);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly data = signal<AdminNewsNewsletterResponse | null>(null);
  protected readonly saveResult = signal<AdminNewsNewsletterSaveResponse | null>(null);

  protected readonly sendFr = signal(true);
  protected readonly sendEn = signal(true);
  protected readonly previewLang = signal<'fr' | 'en'>(uiLocale());

  protected readonly canPublish = computed(() => this.session.canPublish('news'));

  protected readonly pageTitle = computed(() => {
    const news = this.data()?.news;
    const title =
      uiLocale() === 'en'
        ? news?.titleEn || news?.titleFr || ''
        : news?.titleFr || news?.titleEn || '';
    if (!title) return $localize`:@@admin.newsletter.titleDefault:Newsletter`;
    return $localize`:@@admin.newsletter.titleWithNews:Newsletter : ${title}:title:`;
  });

  protected readonly pageSubtitle = $localize`:@@admin.newsletter.subtitle:L’e-mail généré à partir de cette actualité, tel que Listmonk l’enverra.`;
  protected readonly previewGroupLabel = $localize`:@@admin.newsletter.previewLangAria:Langue de prévisualisation`;

  protected readonly listmonkAdminUrl = computed(() => {
    const safe = safeHttpUrl(this.data()?.listmonkUrl);
    if (!safe) return null;
    const base = safe.replace(/\/+$/, '');
    return `${base}/admin/campaigns`;
  });

  protected readonly previewFrameTitle = computed(() =>
    this.previewLang() === 'fr'
      ? $localize`:@@admin.newsletter.previewTitleFr:Aperçu de la newsletter (FR)`
      : $localize`:@@admin.newsletter.previewTitleEn:Aperçu de la newsletter (EN)`,
  );

  protected readonly activePreviewHtml = computed<SafeHtml>(() => {
    const d = this.data();
    const raw = d ? d.previews[this.previewLang()] : '';
    return this.sanitizer.bypassSecurityTrustHtml(raw || '');
  });

  protected readonly canSubmitDrafts = computed(() => {
    const d = this.data();
    if (!d || !d.canSave || !this.canPublish()) return false;
    const frOk = this.sendFr() && d.lists.fr > 0;
    const enOk = this.sendEn() && d.lists.en > 0;
    return frOk || enOk;
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      const rawId = Number(pm.get('id') ?? 0);
      this.id.set(Number.isFinite(rawId) && rawId > 0 ? Math.floor(rawId) : 0);
      this.data.set(null);
      this.saveResult.set(null);
      this.sendFr.set(true);
      this.sendEn.set(true);
      this.saving.set(false);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    const newsId = this.id();
    if (newsId <= 0) {
      this.error.set($localize`:@@admin.newsletter.invalidId:Identifiant d’actualité invalide.`);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getNewsNewsletter(newsId);
      if (seq !== this.loadSeq) return;
      this.data.set(res);
      this.sendFr.set(res.lists.fr > 0);
      this.sendEn.set(res.lists.en > 0);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.newsletter.loadError:Impossible de charger l’aperçu newsletter.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onToggleFr(event: Event): void {
    this.sendFr.set((event.target as HTMLInputElement).checked);
  }

  protected onToggleEn(event: Event): void {
    this.sendEn.set((event.target as HTMLInputElement).checked);
  }

  protected selectPreview(lang: 'fr' | 'en'): void {
    this.previewLang.set(lang);
  }

  protected formatSavedEntry(entry: { lang: 'fr' | 'en'; number: number; updated: boolean }): string {
    const lang = entry.lang.toUpperCase();
    const num = entry.number;
    return entry.updated
      ? $localize`:@@admin.newsletter.savedUpdated:${lang}:lang: (newsletter #${num}:num:, mise à jour)`
      : $localize`:@@admin.newsletter.savedCreated:${lang}:lang: (newsletter #${num}:num:, créée)`;
  }

  protected async saveDrafts(event: Event): Promise<void> {
    event.preventDefault();
    const d = this.data();
    if (!d || this.saving()) return;

    const langs: ('fr' | 'en')[] = [];
    if (this.sendFr() && d.lists.fr > 0) langs.push('fr');
    if (this.sendEn() && d.lists.en > 0) langs.push('en');

    if (langs.length === 0) {
      this.session.notify($localize`:@@admin.newsletter.pickLang:Sélectionnez au moins une langue.`, 'warning');
      return;
    }

    this.saving.set(true);
    this.saveResult.set(null);
    try {
      const res = await this.api.saveNewsNewsletter(this.id(), langs);
      this.saveResult.set(res);
      if (res.errors.length > 0) {
        this.session.notify(
          $localize`:@@admin.newsletter.savePartialError:Certains brouillons Listmonk n’ont pas pu être enregistrés.`,
          'danger',
        );
      } else {
        this.session.notify(
          $localize`:@@admin.newsletter.saveSuccess:Brouillons Listmonk enregistrés. Vérifiez-les et envoyez-les depuis Listmonk.`,
        );
      }
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.newsletter.saveError:Impossible d’enregistrer les brouillons Listmonk.`),
        'danger',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
