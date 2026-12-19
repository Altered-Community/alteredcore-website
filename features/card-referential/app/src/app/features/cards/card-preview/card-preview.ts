import { UpperCasePipe } from '@angular/common';
import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import {
  CARD_RENDERER_STYLES,
  injectCardRendererStyles,
  renderCardElement,
  type CardRenderData,
  type RenderedCardHandle,
} from '../../../../../../../../shared/card-renderer/dist/index';
import { CardRendererService, DEFAULT_ART_CONFIG, type CardRenderInput } from '../../../core/card-renderer.service';
import { PREVIEW_LANGS, type ArtConfig, type PreviewLang, type ReminderMode } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { AcIcon } from '../../../ui/icon/icon';

const SHADOW_STYLE_ID = 'ac-card-renderer-shadow-styles';

function stripArtConfig(card: CardRenderInput): CardRenderInput {
  return { ...card, artConfig: DEFAULT_ART_CONFIG };
}

function shallowRecordEqual(
  a: Readonly<Record<string, string>> | null | undefined,
  b: Readonly<Record<string, string>> | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && a[k] === b[k]);
}

function stringArrayEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function setMetaEqual(a: CardRenderInput['setMeta'], b: CardRenderInput['setMeta']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.reference === b.reference &&
    a.isBaseSet === b.isBaseSet &&
    a.origin === b.origin &&
    a.organizationReference === b.organizationReference &&
    a.hasLogo === b.hasLogo &&
    a.logoVersion === b.logoVersion &&
    a.logoExtension === b.logoExtension &&
    shallowRecordEqual(a.name, b.name)
  );
}

function localizedFieldEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => localizedFieldEqual(v, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    return shallowRecordEqual(a as Readonly<Record<string, string>>, b as Readonly<Record<string, string>>);
  }
  return false;
}

function commonCardEqual(a: CardRenderData | null | undefined, b: CardRenderData | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.reference === b.reference &&
    a.mainCost === b.mainCost &&
    a.recallCost === b.recallCost &&
    a.forestPower === b.forestPower &&
    a.mountainPower === b.mountainPower &&
    a.oceanPower === b.oceanPower &&
    a.reserve === b.reserve &&
    a.permanent === b.permanent &&
    a.cardType?.reference === b.cardType?.reference &&
    a.cardRarity?.reference === b.cardRarity?.reference &&
    localizedFieldEqual(a.name, b.name) &&
    localizedFieldEqual(a.mainEffect, b.mainEffect) &&
    localizedFieldEqual(a.echoEffect, b.echoEffect)
  );
}

function areStructuralCardsEqual(a: CardRenderInput, b: CardRenderInput): boolean {
  if (a === b) return true;
  return (
    a.reference === b.reference &&
    a.cardTypeReference === b.cardTypeReference &&
    a.factionReference === b.factionReference &&
    a.rarityReference === b.rarityReference &&
    a.setReference === b.setReference &&
    a.collectorNumberFormatted === b.collectorNumberFormatted &&
    a.artistName === b.artistName &&
    a.mainCost === b.mainCost &&
    a.recallCost === b.recallCost &&
    a.forestPower === b.forestPower &&
    a.mountainPower === b.mountainPower &&
    a.oceanPower === b.oceanPower &&
    a.reserve === b.reserve &&
    a.permanent === b.permanent &&
    a.setLogoUrl === b.setLogoUrl &&
    a.hasCommunityImages === b.hasCommunityImages &&
    a.imageVersion === b.imageVersion &&
    stringArrayEqual(a.subTypes, b.subTypes) &&
    shallowRecordEqual(a.name, b.name) &&
    shallowRecordEqual(a.mainEffect, b.mainEffect) &&
    shallowRecordEqual(a.echoEffect, b.echoEffect) &&
    shallowRecordEqual(a.flavorText, b.flavorText) &&
    setMetaEqual(a.setMeta, b.setMeta) &&
    commonCardEqual(a.commonCard, b.commonCard)
  );
}

@Component({
  selector: 'ac-card-preview',
  imports: [AcIcon, UpperCasePipe],
  templateUrl: './card-preview.html',
  styleUrl: './card-preview.scss',
})
export class CardPreview implements OnDestroy {
  private readonly host = inject(ALTERED_CORE);
  private readonly mount = inject(EMBED_MOUNT);
  private readonly store = inject(ReferentialStore);
  private readonly renderer = inject(CardRendererService);

  private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');

  readonly card = input.required<CardRenderInput>();
  readonly artUrl = input<string | null>(null);
  readonly allowCdnFallback = input<boolean>(true);
  readonly editableArt = input<boolean>(false);
  readonly statusLabel = input<string>('');
  readonly statusTone = input<'green' | 'orange' | 'neutral'>('neutral');

  readonly artConfigChange = output<ArtConfig>();

  readonly activeLang = model<PreviewLang>('en');
  readonly reminderMode = model<ReminderMode>('printed');
  readonly printedDisabled = input<boolean>(false);
  readonly hidePrinted = input<boolean>(false);
  readonly showReminderToggle = input<boolean>(true);

  protected readonly langs = PREVIEW_LANGS;
  protected readonly reminderOptions: readonly { value: ReminderMode; label: string; hint: string }[] = [
    {
      value: 'printed',
      label: $localize`:@@preview.reminders.printed:Imprimé`,
      hint: $localize`:@@preview.reminders.printedHint:Rappels imprimés sur la carte (utilisé pour l’export visuel)`,
    },
    {
      value: 'beginner',
      label: $localize`:@@preview.reminders.beginner:Débutant`,
      hint: $localize`:@@preview.reminders.beginnerHint:Afficher tous les rappels de règles des fragments`,
    },
    {
      value: 'expert',
      label: $localize`:@@preview.reminders.expert:Expert`,
      hint: $localize`:@@preview.reminders.expertHint:Masquer tous les rappels de règles`,
    },
  ];
  protected readonly visibleReminderOptions = computed(() =>
    this.hidePrinted()
      ? this.reminderOptions.filter((opt) => opt.value !== 'printed')
      : this.reminderOptions,
  );
  protected readonly printedDisabledHint = $localize`:@@preview.reminders.printedDisabledHint:Disponible après création, une fois les rappels imprimés configurés`;
  protected readonly cropStageAriaLabel = $localize`:@@preview.cropStageAria:Recadrage de l’illustration : flèches pour déplacer (Maj pour grand pas), plus et moins pour zoomer.`;
  protected readonly dragging = signal(false);
  protected readonly artState = signal<'loading' | 'loaded' | 'missing'>('loading');
  protected readonly canDragArt = computed(() => this.editableArt() && this.artState() === 'loaded');

  private dragStart: { x: number; y: number; origX: number; origY: number; w: number; h: number } | null = null;
  private activeHandle: RenderedCardHandle | null = null;
  private renderSeq = 0;

  /**
   * Structural card data without `artConfig` (zoom/x/y/flipX), compared structurally
   * so panning or zooming the illustration never tears down and rebuilds the card DOM.
   */
  private readonly structuralCard = computed(
    () => stripArtConfig(this.card()),
    { equal: areStructuralCardsEqual },
  );

  private readonly artConfig = computed(
    () => this.card().artConfig ?? DEFAULT_ART_CONFIG,
    {
      equal: (a, b) => a.zoom === b.zoom && a.x === b.x && a.y === b.y && a.flipX === b.flipX,
    },
  );

  constructor() {
    this.ensureShadowStyles();

    effect(() => {
      const container = this.stageHost()?.nativeElement;
      const structural = this.structuralCard();
      const lang = this.activeLang();
      const art = this.artUrl();
      const allowCdn = this.allowCdnFallback();
      if (!container) return;

      const seq = ++this.renderSeq;
      this.activeHandle?.cleanup();
      this.activeHandle = null;
      container.replaceChildren();

      const ctx = untracked(() => this.store.context());
      const assetsBaseUrl = untracked(() => this.renderer.assetsBaseUrl());
      injectCardRendererStyles(document, assetsBaseUrl);

      const initialArtConfig = untracked(() => this.artConfig());
      const inputCard: CardRenderInput = { ...structural, artConfig: initialArtConfig };
      const placeholderArt = `${assetsBaseUrl}/img/ALT_OFFICIAL_CARDBACK.png`;
      const effectiveArt = art ?? (allowCdn ? undefined : placeholderArt);
      this.artState.set(effectiveArt === placeholderArt ? 'missing' : 'loading');

      const handle = renderCardElement(this.renderer.toCardRenderData(inputCard), {
        locale: lang,
        assetsBaseUrl,
        cdnUrl: ctx?.cdnUrl || this.host.services.cdn || undefined,
        communityCdnUrl: ctx?.communityCdnUrl || ctx?.cdnUrl || undefined,
        illustrationSource: effectiveArt,
        bgTransform: initialArtConfig,
        setLogoSource: inputCard.setLogoUrl,
        commonCard: inputCard.commonCard ?? undefined,
        qrNonce: false,
        onArtStatus: (status) => {
          if (this.renderSeq === seq) {
            this.artState.set(status === 'loaded' ? 'loaded' : 'missing');
          }
        },
      });
      this.activeHandle = handle;
      container.appendChild(handle.element);
    });

    effect(() => {
      const cfg = this.artConfig();
      this.activeHandle?.updateBgTransform(cfg);
    });
  }

  ngOnDestroy(): void {
    this.renderSeq++;
    this.dragStart = null;
    this.dragging.set(false);
    this.activeHandle?.cleanup();
    this.activeHandle = null;
  }

  protected setLang(lang: PreviewLang): void {
    this.activeLang.set(lang);
  }

  protected setReminderMode(mode: ReminderMode): void {
    if (mode === 'printed' && (this.printedDisabled() || this.hidePrinted())) return;
    this.reminderMode.set(mode);
  }

  protected onPointerDown(event: PointerEvent): void {
    if (!this.canDragArt()) return;
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    if (typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failure (e.g. synthetic or unsupported pointerId).
      }
    }
    const cfg = this.artConfig();
    this.dragStart = {
      x: event.clientX,
      y: event.clientY,
      origX: cfg.x,
      origY: cfg.y,
      w: Math.max(1, rect.width),
      h: Math.max(1, rect.height),
    };
    this.dragging.set(true);
  }

  protected onPointerMove(event: PointerEvent): void {
    if (!this.dragStart) return;
    const dxPct = ((event.clientX - this.dragStart.x) / this.dragStart.w) * 100;
    const dyPct = ((event.clientY - this.dragStart.y) / this.dragStart.h) * 100;
    const cfg = this.artConfig();
    const signX = cfg.flipX ? 1 : -1;
    const nextX = Math.min(100, Math.max(0, Math.round(this.dragStart.origX + signX * dxPct)));
    const nextY = Math.min(100, Math.max(0, Math.round(this.dragStart.origY - dyPct)));
    if (nextX === cfg.x && nextY === cfg.y) return;
    const next = { ...cfg, x: nextX, y: nextY };
    this.activeHandle?.updateBgTransform(next);
    this.artConfigChange.emit(next);
  }

  protected onPointerUp(event: PointerEvent): void {
    if (!this.dragStart) return;
    const target = event.currentTarget as HTMLElement | null;
    try {
      if (target && typeof target.releasePointerCapture === 'function') {
        const hasCapture =
          typeof target.hasPointerCapture === 'function' ? target.hasPointerCapture(event.pointerId) : true;
        if (hasCapture) {
          target.releasePointerCapture(event.pointerId);
        }
      }
    } catch {
      // Ignore release failure when pointer capture was already dropped.
    } finally {
      this.dragStart = null;
      this.dragging.set(false);
    }
  }

  protected onWheel(event: WheelEvent): void {
    if (!this.canDragArt()) return;
    event.preventDefault();
    const cfg = this.artConfig();
    const delta = event.deltaY < 0 ? 5 : -5;
    const zoom = Math.min(300, Math.max(100, Math.round(cfg.zoom + delta)));
    if (zoom === cfg.zoom) return;
    const next = { ...cfg, zoom };
    this.activeHandle?.updateBgTransform(next);
    this.artConfigChange.emit(next);
  }

  protected onStageKeydown(event: KeyboardEvent): void {
    if (!this.canDragArt()) return;
    const cfg = this.artConfig();
    const panStep = event.shiftKey ? 10 : 2;
    const zoomStep = event.shiftKey ? 10 : 5;
    const signX = cfg.flipX ? 1 : -1;
    let next: ArtConfig;

    switch (event.key) {
      case 'ArrowLeft':
        next = { ...cfg, x: Math.min(100, Math.max(0, cfg.x - signX * panStep)) };
        break;
      case 'ArrowRight':
        next = { ...cfg, x: Math.min(100, Math.max(0, cfg.x + signX * panStep)) };
        break;
      case 'ArrowUp':
        next = { ...cfg, y: Math.min(100, Math.max(0, cfg.y + panStep)) };
        break;
      case 'ArrowDown':
        next = { ...cfg, y: Math.min(100, Math.max(0, cfg.y - panStep)) };
        break;
      case '+':
      case '=':
        next = { ...cfg, zoom: Math.min(300, Math.max(100, cfg.zoom + zoomStep)) };
        break;
      case '-':
      case '_':
        next = { ...cfg, zoom: Math.min(300, Math.max(100, cfg.zoom - zoomStep)) };
        break;
      default:
        return;
    }

    event.preventDefault();
    if (next.x === cfg.x && next.y === cfg.y && next.zoom === cfg.zoom) return;
    this.activeHandle?.updateBgTransform(next);
    this.artConfigChange.emit(next);
  }

  private ensureShadowStyles(): void {
    const root = this.mount.root;
    if (!(root instanceof ShadowRoot)) return;
    if (root.getElementById(SHADOW_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = SHADOW_STYLE_ID;
    style.textContent = CARD_RENDERER_STYLES;
    root.appendChild(style);
  }
}
