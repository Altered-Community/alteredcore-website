import { Component, computed, inject, signal } from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { ThemeService } from '../../../core/theme/theme.service';
import { assetUrl } from '../../../core/asset-url';
import { factionIconSrc } from '../../../core/assets';
import { AcSelect, type AcOption } from '../../../ui/fields/select/select';
import { AcIcon, type AcIconName } from '../../../ui/icon';
import { AcDensityService } from '../../../ui/layout.services';

@Component({
  selector: 'app-design-system-page',
  imports: [AcIcon, AcSelect],
  templateUrl: './design-system.page.html',
  styleUrl: './design-system.page.scss',
})
export class DesignSystemPage {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly theme = inject(ThemeService);
  private readonly density = inject(AcDensityService);

  protected readonly isDark = computed(() => this.theme.theme() === 'dark');
  protected readonly currentDensity = this.density.density;
  protected readonly colOpen1 = signal(true);
  protected readonly colOpen2 = signal(false);
  protected readonly drawerStartOpen = signal(true);
  protected readonly drawerEndOpen = signal(true);
  protected readonly toastVisible = signal(false);
  protected readonly selectedFormat = signal('standard');
  protected readonly selectedHero = signal('teija');
  protected readonly selectedFileName = signal<string | null>(null);

  protected readonly sampleCommonThumbUrl = computed(
    () => `${this.bootstrap.cdnUrl()}/cards/en/CORE/ALT_CORE_B_AX_04_C.webp`,
  );
  protected readonly sampleRareThumbUrl = computed(
    () => `${this.bootstrap.cdnUrl()}/cards/en/CORE/ALT_CORE_B_AX_04_R1.webp`,
  );

  protected readonly formatOptions: AcOption[] = [
    { value: 'standard', label: 'Standard' },
    { value: 'frontier', label: 'Frontier' },
    { value: 'singleton', label: 'Singleton' },
  ];

  protected readonly heroOptions: AcOption[] = [
    { value: '', label: 'All heroes' },
    { value: 'della', label: 'Della & Bolt', group: 'Axiom', color: 'var(--ac-faction-axiom)' },
    { value: 'isaree', label: 'Isaree & Pebble', group: 'Axiom', color: 'var(--ac-faction-axiom)' },
    { value: 'sierra', label: 'Sierra & Oddball', group: 'Axiom', color: 'var(--ac-faction-axiom)' },
    { value: 'treyst', label: 'Treyst & Rossum', group: 'Axiom', color: 'var(--ac-faction-axiom)' },
    { value: 'kojo', label: 'Kojo & Booda', group: 'Bravos', color: 'var(--ac-faction-bravos)' },
    { value: 'teija', label: 'Teija & Nauraa', group: 'Muna', color: 'var(--ac-faction-muna)' },
    { value: 'akesha', label: 'Akesha & Taru', group: 'Yzmir', color: 'var(--ac-faction-yzmir)' },
    { value: 'moyo', label: 'Moyo & Silk', group: 'Yzmir', color: 'var(--ac-faction-yzmir)' },
  ];

  protected readonly biomeForestUrl = assetUrl('assets/biome/F.webp');
  protected readonly factionAxUrl = factionIconSrc('AX');
  protected readonly factionBrUrl = factionIconSrc('BR');

  protected readonly colourGroups: { group: string; names: string[] }[] = [
    {
      group: 'Neutrals',
      names: [
        'text',
        'text-2',
        'text-muted',
        'text-disabled',
        'border-dashed',
        'border-control',
        'border',
        'divider',
        'track',
        'scrollbar',
        'scrollbar-hover',
        'bg-app',
        'bg-subtle',
        'surface',
        'inverse',
        'on-inverse',
        'on-strong',
      ],
    },
    {
      group: 'Brand',
      names: ['primary', 'primary-strong', 'primary-border', 'primary-soft', 'primary-tint', 'on-primary', 'link', 'link-hover', 'focus'],
    },
    {
      group: 'Semantic',
      names: [
        'success',
        'success-soft',
        'danger',
        'danger-soft',
        'required',
        'warning',
        'warning-soft',
        'accent',
        'accent-soft',
        'info',
        'info-soft',
        'like',
        'discord',
      ],
    },
    {
      group: 'Charts',
      names: ['chart-main', 'chart-reserve', 'chart-axis'],
    },
    {
      group: 'Hero banner and overlays',
      names: [
        'hero-from',
        'hero-to',
        'on-hero',
        'on-hero-muted',
        'hero-button',
        'hero-button-hover',
        'hero-button-border',
        'on-hero-button',
        'hero-scrim',
        'placeholder-from',
        'placeholder-to',
        'scrim',
        'overlay-control',
        'overlay-chip',
        'overlay-label',
        'overlay-strong',
        'overlay-light',
      ],
    },
  ];

  protected readonly factions = ['axiom', 'bravos', 'lyra', 'muna', 'ordis', 'yzmir'];

  protected readonly fonts = [
    { token: 'display', sample: 'Page title' },
    { token: 'title', sample: 'Large title' },
    { token: 'heading', sample: 'Section heading' },
    { token: 'body-strong', sample: 'Strong body' },
    { token: 'body', sample: 'Body — controls, lists, cards' },
    { token: 'prose', sample: 'Prose — news and rules, for long reading' },
    { token: 'small', sample: 'Small' },
    { token: 'caption', sample: 'Caption' },
    { token: 'micro', sample: 'Micro' },
    { token: 'overline', sample: 'Overline' },
  ];

  protected readonly fontSizes = ['display', 'title', 'title-sm', 'heading', 'prose', 'body-strong', 'body', 'small', 'caption', 'micro'];

  protected readonly textClasses = [
    { cls: 'ac-text-display', sample: 'Page title' },
    { cls: 'ac-text-title', sample: 'Large title' },
    { cls: 'ac-text-heading', sample: 'Section heading' },
    { cls: 'ac-text-strong', sample: 'Item title' },
    { cls: 'ac-text-body', sample: 'Body text' },
    { cls: 'ac-text-small', sample: 'Secondary line' },
    { cls: 'ac-text-caption', sample: 'Caption' },
    { cls: 'ac-text-overline', sample: 'Group label' },
    { cls: 'ac-text-muted', sample: 'Muted (colour only)' },
  ];

  protected readonly spaces = ['0-5', '1', '1-5', '2', '2-5', '3', '4', '5', '6', '8', '10', '12'];
  protected readonly radii = ['xs', 'sm', 'md', 'control', 'lg', 'card', 'dialog', 'sheet', 'pill'];
  protected readonly shadows = ['e1', 'card', 'e2', 'e3', 'fab', 'sheet', 'drawer', 'dialog'];
  protected readonly iconSizes: { cls: string; size: number }[] = [
    { cls: 'ac-icon--14', size: 14 },
    { cls: 'ac-icon--16', size: 16 },
    { cls: 'ac-icon--18', size: 18 },
    { cls: 'ac-icon--20', size: 20 },
    { cls: 'ac-icon--24', size: 24 },
  ];

  protected readonly icons: AcIconName[] = [
    'house',
    'search',
    'plus',
    'pencil',
    'trash-2',
    'copy',
    'external-link',
    'heart',
    'star',
    'eye',
    'lock',
    'user',
    'settings',
    'log-out',
    'layers',
    'layout-grid',
    'list',
    'funnel',
    'calendar',
    'map-pin',
    'trophy',
    'newspaper',
    'info',
    'triangle-alert',
    'circle-check',
    'brand-discord',
    'brand-github',
  ];

  protected readonly radioLayouts = [
    { mod: '', name: 'Default' },
    { mod: 'ac-radio-card--stacked', name: 'Stacked' },
    { mod: 'ac-radio-card--compact', name: 'Compact' },
  ];

  protected readonly radioFormats = [
    { name: 'Standard', desc: 'The official format, ranked play.', tone: 'green', tag: 'Ranked' },
    { name: 'Frontier', desc: 'Recent sets only.', tone: 'violet', tag: 'New' },
    { name: 'Singleton', desc: 'One copy of each card.', tone: 'red', tag: 'Banned list' },
  ];

  protected toggleTheme(): void {
    this.theme.toggle();
  }

  protected setDensity(mode: 'pointer' | 'touch'): void {
    this.density.set(mode);
  }

  protected showToast(): void {
    this.toastVisible.set(true);
  }

  protected hideToast(): void {
    this.toastVisible.set(false);
  }

  protected onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    this.selectedFileName.set(input?.files?.[0]?.name ?? null);
  }
}
