import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import type { SiteLang } from '../../core/bootstrap/site-bootstrap.models';
import { LocaleService } from '../../core/i18n/locale.service';
import { ThemeService } from '../../core/theme/theme.service';
import { AcIcon, AcIconButton, AcSegmented, type AcSegment } from '../../ui';
import { AcRichContent } from '../../ui/rich-content/rich-content';
import { resolveSiteRoute } from '../site-route';

const LANG_OPTIONS: AcSegment<SiteLang>[] = [
  { value: 'en', label: 'EN' },
  { value: 'fr', label: 'FR' },
  { value: 'es', label: 'ES' },
  { value: 'it', label: 'IT' },
  { value: 'de', label: 'DE' },
];

@Component({
  selector: 'ac-site-footer',
  imports: [RouterLink, AcIcon, AcIconButton, AcSegmented, AcRichContent],
  templateUrl: './site-footer.html',
  styleUrl: './site-footer.scss',
})
export class AcSiteFooter {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly theme = inject(ThemeService);
  private readonly locale = inject(LocaleService);

  protected readonly year = new Date().getFullYear();
  protected readonly siteName = this.bootstrap.siteName;
  protected readonly footer = this.bootstrap.footer;
  protected readonly isDark = computed(() => this.theme.theme() === 'dark');
  protected readonly lang = this.locale.lang;
  protected readonly langOptions = LANG_OPTIONS;
  protected readonly columns = computed(() =>
    this.footer().columns.map((col, idx) => ({
      ...col,
      index: idx + 1,
      links: col.links.map((link) => ({
        ...link,
        route: resolveSiteRoute(link.url, this.bootstrap.baseUrl()),
        external: /^https?:\/\//i.test(link.url),
      })),
    })),
  );
  protected readonly themeLabel = computed(() =>
    this.isDark() ? $localize`:@@shell.theme.lightMode:Mode clair` : $localize`:@@shell.theme.darkMode:Mode sombre`,
  );
  protected readonly langLabel = $localize`:@@shell.lang.label:Langue`;

  protected toggleTheme(): void {
    this.theme.toggle();
  }

  protected setLang(lang: string | undefined): void {
    if (lang) void this.locale.switchLanguage(lang as SiteLang);
  }
}
