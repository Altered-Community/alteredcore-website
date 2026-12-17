import { Component, computed, inject, output, signal } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import { CardRendererService, DEFAULT_ART_CONFIG } from '../../../core/card-renderer.service';
import { localizedValue, type StalePrintItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';

interface QueueRow {
  item: StalePrintItem;
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
}

@Component({
  selector: 'ac-stale-queue',
  imports: [AcIcon],
  templateUrl: './stale-queue.html',
  styleUrl: './stale-queue.scss',
})
export class StaleQueue {
  private readonly api = inject(CardApiService);
  private readonly renderer = inject(CardRendererService);
  protected readonly store = inject(ReferentialStore);
  private readonly toast = inject(ToastService);

  readonly closed = output<boolean>();

  protected readonly loading = signal(true);
  protected readonly running = signal(false);
  protected readonly rows = signal<QueueRow[]>([]);
  protected readonly loadError = signal<string | null>(null);

  protected readonly doneCount = computed(() => this.rows().filter((r) => r.status === 'done').length);
  protected readonly totalCount = computed(() => this.rows().length);
  protected readonly progressPct = computed(() => {
    const t = this.totalCount();
    return t === 0 ? 0 : Math.round((this.doneCount() / t) * 100);
  });

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const res = await this.api.getStalePrints();
      this.rows.set((res.items ?? []).map((item) => ({ item, status: 'pending' })));
    } catch (err) {
      this.loadError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.loading.set(false);
    }
  }

  protected familyTitle(item: StalePrintItem): string {
    return localizedValue(item.family?.name, this.store.uiLang()) || `#${item.cardFamilyId}`;
  }

  protected async runAll(): Promise<void> {
    if (this.running()) return;
    if (!this.renderer.hasUniversalRenderer()) {
      this.toast.show(
        $localize`:@@stale.rendererMissing:Le moteur de rendu universel n’est pas encore disponible.`,
        'danger',
      );
      return;
    }
    this.running.set(true);
    let anyChanged = false;
    const list = this.rows();
    for (let i = 0; i < list.length; i++) {
      if (list[i].status === 'done') continue;
      this.patchRow(i, { status: 'running', error: undefined });
      const ref = list[i].item.reference;
      try {
        const card = await this.api.getCard(ref);
        const artRes = await fetch(this.api.sourceArtProxyUrl(ref), { credentials: 'same-origin' });
        if (!artRes.ok) throw new Error(`Source art HTTP ${artRes.status}`);
        const sourceBlob = await artRes.blob();

        const setObj = this.store.setByRef(card.print.setReference) ?? list[i].item.set;
        const artConfig = card.print.artConfig ?? list[i].item.artConfig ?? { ...DEFAULT_ART_CONFIG };
        const renderInput = CardRendererService.toRenderInput(card.family, card.print, {
          artistName: card.artist?.nickName ?? this.store.artistName(card.print.artistId),
          mainEffect: card.mainEffect ?? {},
          echoEffect: card.echoEffect ?? {},
          setLogoUrl: this.store.setLogoUrl(setObj),
          setMeta: setObj,
        });
        renderInput.artConfig = { ...DEFAULT_ART_CONFIG, ...artConfig };

        const bundle = await this.renderer.exportAllLocales(renderInput, sourceBlob);
        const fd = this.renderer.buildUploadFormData(bundle, {
          artConfig,
          reason: 'Batch regenerate stale visuals',
        });
        await this.api.uploadPrintImages(ref, fd);
        this.patchRow(i, { status: 'done' });
        anyChanged = true;
      } catch (err) {
        this.patchRow(i, {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    this.running.set(false);
    if (anyChanged) {
      this.toast.show(
        $localize`:@@stale.finished:Régénération terminée (${this.doneCount()}:done:/${this.totalCount()}:total:).`,
        'success',
      );
    }
  }

  protected close(): void {
    if (this.running()) return;
    this.closed.emit(this.doneCount() > 0);
  }

  private patchRow(index: number, patch: Partial<QueueRow>): void {
    this.rows.update((items) => items.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }
}
