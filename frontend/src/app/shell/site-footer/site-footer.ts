import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { LocaleService, SITE_LANG_OPTIONS } from '../../core/i18n/locale.service';
import { ThemeService } from '../../core/theme/theme.service';
import { AcIconButton } from '../../ui/buttons/icon-button/icon-button';
import { AcSegmented } from '../../ui/fields/segmented/segmented';
import { AcIcon } from '../../ui/icon/icon';
import { AcRichContent } from '../../ui/rich-content/rich-content';
import { resolveSiteRouteTarget } from '../site-route';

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
  protected readonly langSelection = this.locale.selection;
  protected readonly langOptions = SITE_LANG_OPTIONS;
  protected readonly columns = computed(() =>
    this.footer().columns.map((col, idx) => ({
      ...col,
      index: idx + 1,
      links: col.links.map((link) => ({
        ...link,
        route: resolveSiteRouteTarget(link.url, this.bootstrap.baseUrl(), this.bootstrap.codePageSlugs()),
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
    void this.locale.selectLanguage(lang);
  }
}
