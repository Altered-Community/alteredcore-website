import { Component, computed, inject, signal } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { hasControlOrBackslash, safeHttpUrl } from '../../../../core/http/safe-url';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcTabs, type AcTab } from '../../../../ui/nav';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-site-settings-page',
  imports: [AdminPageHeader, AcTabs, AcButton, AcIcon, AcTextValue],
  templateUrl: './site-settings.page.html',
  styleUrl: './site-settings.page.scss',
})
export class AdminSiteSettingsPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly activeTab = signal('general');

  protected readonly siteName = signal('');
  protected readonly defaultSiteName = signal('AlteredCore');
  protected readonly cookieConsentEn = signal('');
  protected readonly cookieConsentFr = signal('');
  protected readonly metaDescriptionEn = signal('');
  protected readonly metaDescriptionFr = signal('');
  protected readonly defaultMetaDescriptionEn = signal('');
  protected readonly defaultMetaDescriptionFr = signal('');
  protected readonly ogImage = signal('');
  protected readonly twitterHandle = signal('');

  protected readonly canEdit = computed(() => this.session.canEdit('settings'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canEdit() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = $localize`:@@admin.siteSettings.title:Paramètres du site`;
  protected readonly tabsAriaLabel = $localize`:@@admin.siteSettings.tabsAria:Catégories de paramètres`;
  protected readonly cookiePlaceholder = $localize`:@@admin.siteSettings.cookiePlaceholder:Laisser vide pour le texte par défaut`;
  protected readonly ogImagePlaceholder = 'assets/og-image.jpg';
  protected readonly twitterPlaceholder = '@AlteredCore';
  protected readonly siteNameHint = computed(
    () =>
      $localize`:@@admin.siteSettings.siteNameHint:Laisser vide pour utiliser la valeur par défaut (${this.defaultSiteName()}:defaultName:).`,
  );

  protected readonly tabs: AcTab[] = [
    { id: 'general', label: $localize`:@@admin.siteSettings.tabGeneral:Général`, icon: 'settings' },
    { id: 'cookie', label: $localize`:@@admin.siteSettings.tabCookie:Consentement cookies`, icon: 'cookie' },
    { id: 'seo', label: $localize`:@@admin.siteSettings.tabSeo:SEO & Réseaux sociaux`, icon: 'globe' },
  ];

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([
      this.siteName(),
      this.cookieConsentEn(),
      this.cookieConsentFr(),
      this.metaDescriptionEn(),
      this.metaDescriptionFr(),
      this.ogImage(),
      this.twitterHandle(),
    ]);
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const data = await this.api.getSettings();
      this.siteName.set(data.siteName ?? '');
      this.defaultSiteName.set(data.defaultSiteName || 'AlteredCore');
      this.cookieConsentEn.set(data.cookieConsentEn ?? '');
      this.cookieConsentFr.set(data.cookieConsentFr ?? '');
      this.metaDescriptionEn.set(data.metaDescriptionEn ?? '');
      this.metaDescriptionFr.set(data.metaDescriptionFr ?? '');
      this.defaultMetaDescriptionEn.set(data.defaultMetaDescriptionEn ?? '');
      this.defaultMetaDescriptionFr.set(data.defaultMetaDescriptionFr ?? '');
      this.ogImage.set(data.ogImage ?? '');
      this.twitterHandle.set(data.twitterHandle ?? '');
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.siteSettings.loadError:Impossible de charger les paramètres du site.`),
      );
    } finally {
      this.loading.set(false);
    }
  }

  protected onTextInput(target: ReturnType<typeof signal<string>>, event: Event): void {
    target.set((event.target as HTMLInputElement | HTMLTextAreaElement).value);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.saving()) return;

    const og = this.ogImage().trim();
    if (og && !this.isValidOgImage(og)) {
      this.error.set(
        $localize`:@@admin.siteSettings.ogImageError:L’image OG par défaut doit être un chemin relatif valide ou une URL http(s).`,
      );
      this.activeTab.set('seo');
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    try {
      const updated = await this.api.saveSettings({
        siteName: this.siteName().trim(),
        cookieConsentEn: this.cookieConsentEn().trim(),
        cookieConsentFr: this.cookieConsentFr().trim(),
        metaDescriptionEn: this.metaDescriptionEn().trim(),
        metaDescriptionFr: this.metaDescriptionFr().trim(),
        ogImage: og,
        twitterHandle: this.twitterHandle().trim(),
      });
      this.siteName.set(updated.siteName ?? '');
      this.cookieConsentEn.set(updated.cookieConsentEn ?? '');
      this.cookieConsentFr.set(updated.cookieConsentFr ?? '');
      this.metaDescriptionEn.set(updated.metaDescriptionEn ?? '');
      this.metaDescriptionFr.set(updated.metaDescriptionFr ?? '');
      this.ogImage.set(updated.ogImage ?? '');
      this.twitterHandle.set(updated.twitterHandle ?? '');
      this.initialSnapshot.set(this.formSnapshot());
      this.session.notify($localize`:@@admin.siteSettings.saved:Paramètres enregistrés.`);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.siteSettings.saveError:Impossible d’enregistrer les paramètres.`),
      );
    } finally {
      this.saving.set(false);
    }
  }

  private isValidOgImage(value: string): boolean {
    if (value.includes('..') || value.startsWith('//') || hasControlOrBackslash(value)) {
      return false;
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.includes(':')) {
      return safeHttpUrl(value) !== null;
    }
    return true;
  }
}
