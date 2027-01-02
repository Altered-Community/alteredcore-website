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
  protected readonly dragging = signal(false);
  protected readonly artState = signal<'loading' | 'loaded' | 'missing'>('loading');
  protected readonly canDragArt = computed(() => this.editableArt() && this.artState() === 'loaded');

  private dragStart: { x: number; y: number; origX: number; origY: number; w: number; h: number } | null = null;
  private activeHandle: RenderedCardHandle | null = null;
  private renderSeq = 0;

  /**
   * Structural card data without `artConfig` (zoom/x/y/flipX), serialized for value equality
   * so panning or zooming the illustration never tears down and rebuilds the card DOM.
   */
  private readonly structuralCard = computed(
    () => stripArtConfig(this.card()),
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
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

      const ctx = this.store.context();
      const assetsBaseUrl = this.renderer.assetsBaseUrl();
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
    target.setPointerCapture(event.pointerId);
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
    (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    this.dragStart = null;
    this.dragging.set(false);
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
