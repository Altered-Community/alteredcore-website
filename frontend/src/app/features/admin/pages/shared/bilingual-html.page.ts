import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader, AdminTinymceEditor } from '../../ui';

export type AdminBilingualPageKind = 'homepage' | 'privacy';

interface BilingualPageMeta {
  kind: AdminBilingualPageKind;
  section: 'homepage' | 'privacy';
  icon: 'house' | 'shield';
  publicPath: '/' | '/pages/privacy';
  editorPrefix: 'homepage' | 'privacy';
  editorHeight: number;
  sideBySide: boolean;
  trimOnSave: boolean;
}

const BILINGUAL_PAGE_META: Record<AdminBilingualPageKind, BilingualPageMeta> = {
  homepage: {
    kind: 'homepage',
    section: 'homepage',
    icon: 'house',
    publicPath: '/',
    editorPrefix: 'homepage',
    editorHeight: 340,
    sideBySide: false,
    trimOnSave: false,
  },
  privacy: {
    kind: 'privacy',
    section: 'privacy',
    icon: 'shield',
    publicPath: '/pages/privacy',
    editorPrefix: 'privacy',
    editorHeight: 440,
    sideBySide: true,
    trimOnSave: true,
  },
};

interface BilingualPageCopy {
  title: string;
  subtitle: string;
  viewLabel: string;
  loadingLabel: string;
  langEnLabel: string;
  langFrLabel: string;
  editorEnAria: string;
  editorFrAria: string;
  loadError: string;
  savedMessage: string;
  saveError: string;
  saveLabel: string;
}

function resolveBilingualPageKind(raw: unknown): AdminBilingualPageKind {
  return raw === 'privacy' ? 'privacy' : 'homepage';
}

function buildBilingualPageCopy(kind: AdminBilingualPageKind): BilingualPageCopy {
  if (kind === 'privacy') {
    return {
      title: $localize`:@@admin.privacy.title:Politique de confidentialité / RGPD`,
      subtitle: '',
      viewLabel: $localize`:@@admin.privacy.viewPage:Voir la page publique`,
      loadingLabel: $localize`:@@admin.privacy.loading:Chargement de la politique de confidentialité…`,
      langEnLabel: $localize`:@@admin.privacy.langEn:Anglais`,
      langFrLabel: $localize`:@@admin.privacy.langFr:Français`,
      editorEnAria: $localize`:@@admin.privacy.editorEnAria:Politique de confidentialité en anglais`,
      editorFrAria: $localize`:@@admin.privacy.editorFrAria:Politique de confidentialité en français`,
      loadError: $localize`:@@admin.privacy.loadError:Impossible de charger la politique de confidentialité.`,
      savedMessage: $localize`:@@admin.privacy.saved:Politique de confidentialité enregistrée.`,
      saveError: $localize`:@@admin.privacy.saveError:Impossible d’enregistrer la politique de confidentialité.`,
      saveLabel: $localize`:@@admin.common.save:Enregistrer`,
    };
  }
  return {
    title: $localize`:@@admin.homepage.title:Page d’accueil`,
    subtitle: $localize`:@@admin.homepage.subtitle:Contenu affiché sous la section d’actualités sur la page d’accueil. Les deux langues sont optionnelles — l’anglais sert de repli.`,
    viewLabel: $localize`:@@admin.homepage.viewSite:Voir l’accueil`,
    loadingLabel: $localize`:@@admin.homepage.loading:Chargement de la page d’accueil…`,
    langEnLabel: $localize`:@@admin.homepage.contentEn:Contenu anglais`,
    langFrLabel: $localize`:@@admin.homepage.contentFr:Contenu français`,
    editorEnAria: $localize`:@@admin.homepage.contentEnAria:Contenu anglais de la page d’accueil`,
    editorFrAria: $localize`:@@admin.homepage.contentFrAria:Contenu français de la page d’accueil`,
    loadError: $localize`:@@admin.homepage.loadError:Impossible de charger le contenu de la page d’accueil.`,
    savedMessage: $localize`:@@admin.homepage.saved:Page d’accueil enregistrée.`,
    saveError: $localize`:@@admin.homepage.saveError:Impossible d’enregistrer la page d’accueil.`,
    saveLabel: $localize`:@@admin.common.save:Enregistrer`,
  };
}

@Component({
  selector: 'app-admin-bilingual-html-page',
  imports: [AcButton, AcIcon, AdminPageHeader, AdminTinymceEditor],
  templateUrl: './bilingual-html.page.html',
  styleUrl: './bilingual-html.page.scss',
})
export class AdminBilingualHtmlPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private readonly initialSnapshot = signal<string | null>(null);
  private loadSeq = 0;

  protected readonly kind = signal<AdminBilingualPageKind>('homepage');
  protected readonly meta = computed(() => BILINGUAL_PAGE_META[this.kind()]);
  protected readonly copy = computed(() => buildBilingualPageCopy(this.kind()));

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly contentEn = signal('');
  protected readonly contentFr = signal('');

  protected readonly canEdit = computed(() => this.session.canEdit(this.meta().section));
  protected readonly publicUrl = computed(() => this.bootstrap.siteUrl(this.meta().publicPath));
  protected readonly editorEnId = computed(() => `${this.meta().editorPrefix}-content-en`);
  protected readonly editorFrId = computed(() => `${this.meta().editorPrefix}-content-fr`);
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canEdit() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  constructor() {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      const nextKind = resolveBilingualPageKind(data['bilingualPageKind']);
      this.kind.set(nextKind);
      this.initialSnapshot.set(null);
      this.contentEn.set('');
      this.contentFr.set('');
      void this.load(nextKind);
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([this.contentEn(), this.contentFr()]);
  }

  protected async load(kind: AdminBilingualPageKind = this.kind()): Promise<void> {
    const seq = ++this.loadSeq;
    const copy = buildBilingualPageCopy(kind);
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = kind === 'privacy' ? await this.api.getPrivacy() : await this.api.getHomepage();
      if (seq !== this.loadSeq) return;
      this.contentEn.set(res.contentEn ?? '');
      this.contentFr.set(res.contentFr ?? '');
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(extractApiError(err, copy.loadError));
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.saving()) return;

    const meta = this.meta();
    const copy = this.copy();
    const payload = {
      contentEn: meta.trimOnSave ? this.contentEn().trim() : this.contentEn(),
      contentFr: meta.trimOnSave ? this.contentFr().trim() : this.contentFr(),
    };

    this.saving.set(true);
    this.error.set(null);
    try {
      const saved =
        meta.kind === 'privacy' ? await this.api.savePrivacy(payload) : await this.api.saveHomepage(payload);
      this.contentEn.set(saved.contentEn ?? '');
      this.contentFr.set(saved.contentFr ?? '');
      this.initialSnapshot.set(this.formSnapshot());
      this.session.notify(copy.savedMessage);
    } catch (err: unknown) {
      this.error.set(extractApiError(err, copy.saveError));
    } finally {
      this.saving.set(false);
    }
  }
}
