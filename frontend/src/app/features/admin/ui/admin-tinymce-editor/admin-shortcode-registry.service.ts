import { Service, inject } from '@angular/core';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminShortcodeDef } from '../../core/admin.models';

function buildFallbackShortcodes(): AdminShortcodeDef[] {
  return [
    {
      tag: 'btn',
      buttonId: 'sc_btn',
      mceIcon: 'new-tab',
      label: $localize`:@@admin.shortcode.fallback.btnLabel:Bouton`,
      description: $localize`:@@admin.shortcode.fallback.btnDesc:Insérer un bouton stylisé`,
      params: [
        { name: 'text', label: $localize`:@@admin.shortcode.fallback.textParam:Libellé`, type: 'input', required: true },
        { name: 'url', label: $localize`:@@admin.shortcode.fallback.urlParam:URL`, type: 'input', required: true },
        {
          name: 'style',
          label: $localize`:@@admin.shortcode.fallback.styleParam:Style`,
          type: 'selectbox',
          items: [
            { value: 'primary', text: $localize`:@@admin.shortcode.fallback.stylePrimary:Primary` },
            { value: 'secondary', text: $localize`:@@admin.shortcode.fallback.styleSecondary:Secondary` },
            { value: 'outline-primary', text: $localize`:@@admin.shortcode.fallback.styleOutlinePrimary:Outline primary` },
            { value: 'danger', text: $localize`:@@admin.shortcode.fallback.styleDanger:Danger` },
          ],
          default: 'primary',
        },
        { name: 'blank', label: $localize`:@@admin.shortcode.fallback.blankParam:Nouvel onglet`, type: 'checkbox', default: false },
      ],
    },
    {
      tag: 'section-title',
      buttonId: 'sc_section_title',
      mceIcon: 'h2',
      label: $localize`:@@admin.shortcode.fallback.sectionTitleLabel:Titre de section`,
      description: $localize`:@@admin.shortcode.fallback.sectionTitleDesc:Insérer un titre de section`,
      params: [
        { name: 'title', label: $localize`:@@admin.shortcode.fallback.titleParam:Titre`, type: 'input', required: true },
        { name: 'subtitle', label: $localize`:@@admin.shortcode.fallback.subtitleParam:Sous-titre`, type: 'input' },
      ],
    },
    {
      tag: 'card',
      buttonId: 'sc_card',
      mceIcon: 'template',
      label: $localize`:@@admin.shortcode.fallback.cardLabel:Carte contenu`,
      description: $localize`:@@admin.shortcode.fallback.cardDesc:Insérer une carte éditoriale`,
      params: [
        { name: 'title', label: $localize`:@@admin.shortcode.fallback.titleParam:Titre`, type: 'input', required: true },
        { name: 'text', label: $localize`:@@admin.shortcode.fallback.cardTextParam:Texte`, type: 'input' },
        { name: 'url', label: $localize`:@@admin.shortcode.fallback.linkParam:Lien`, type: 'input' },
      ],
    },
    {
      tag: 'altered-card',
      buttonId: 'sc_altered_card',
      mceIcon: 'image',
      label: $localize`:@@admin.shortcode.fallback.alteredCardLabel:Carte Altered`,
      description: $localize`:@@admin.shortcode.fallback.alteredCardDesc:Intégrer une carte Altered par référence`,
      params: [
        { name: 'ref', label: $localize`:@@admin.shortcode.fallback.refParam:Référence carte`, type: 'input', required: true },
        { name: 'name', label: $localize`:@@admin.shortcode.fallback.displayLabelParam:Libellé affiché`, type: 'input' },
      ],
    },
    {
      tag: 'altered-card-unique',
      buttonId: 'sc_altered_card_unique',
      mceIcon: 'image',
      label: $localize`:@@admin.shortcode.fallback.uniqueCardLabel:Carte Altered Unique`,
      description: $localize`:@@admin.shortcode.fallback.uniqueCardDesc:Intégrer une carte Unique Altered`,
      params: [
        { name: 'ref', label: $localize`:@@admin.shortcode.fallback.uniqueRefParam:Référence unique`, type: 'input', required: true },
      ],
    },
  ];
}

@Service()
export class AdminShortcodeRegistry {
  private readonly api = inject(AdminApiService);
  private cached: AdminShortcodeDef[] | null = null;
  private inflight: Promise<AdminShortcodeDef[]> | null = null;

  async getShortcodes(force = false): Promise<AdminShortcodeDef[]> {
    if (!force && this.cached) return this.cached;
    if (!force && this.inflight) return this.inflight;
    const req = this.api
      .listShortcodes()
      .then((res) => {
        const list = res.shortcodes?.length ? res.shortcodes : buildFallbackShortcodes();
        this.cached = list;
        return list;
      })
      .catch(() => buildFallbackShortcodes())
      .finally(() => {
        if (this.inflight === req) this.inflight = null;
      });
    this.inflight = req;
    return req;
  }

  invalidate(): void {
    this.cached = null;
    this.inflight = null;
  }
}
