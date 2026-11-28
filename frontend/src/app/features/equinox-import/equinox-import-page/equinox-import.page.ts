import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

interface ParsedDeck {
  name: string;
  format: string;
  hero: string;
  cards: unknown[];
  matching_ids?: string[];
}

interface ParseZipResponse {
  ok: boolean;
  error?: string;
  token_present?: boolean;
  dedup_warn?: boolean;
  decks?: ParsedDeck[];
}

interface ImportDeckResponse {
  ok: boolean;
  status: 'imported' | 'skip' | 'error';
  id?: string;
  error_msg?: string;
}

type QueueStatus = 'idle' | 'parsing' | 'importing' | 'paused' | 'done' | 'cancelled';
type ItemStatus = 'pending' | 'current' | 'imported' | 'skip' | 'error';

interface ImportItem extends ParsedDeck {
  index: number;
  status: ItemStatus;
  importedId?: string;
  errorMsg?: string;
}

const RATE_MS = 1000;

@Component({
  selector: 'app-equinox-import-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './equinox-import.page.html',
  styleUrl: './equinox-import.page.scss',
})
export class EquinoxImportPage implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly auth = inject(AuthService);

  protected readonly selectedFile = signal<File | null>(null);
  protected readonly queueState = signal<QueueStatus>('idle');
  protected readonly errorMsg = signal('');
  protected readonly dedupWarn = signal(false);
  protected readonly items = signal<ImportItem[]>([]);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastStart = 0;

  protected readonly doneCount = computed(
    () => this.items().filter((i) => i.status === 'imported' || i.status === 'skip' || i.status === 'error').length,
  );

  protected readonly progressPct = computed(() => {
    const total = this.items().length;
    if (total === 0) return 0;
    return Math.round((this.doneCount() / total) * 100);
  });

  ngOnDestroy(): void {
    if (this.timer !== null) clearTimeout(this.timer);
  }

  protected onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedFile.set(input.files?.[0] ?? null);
    this.errorMsg.set('');
  }

  protected async submitZip(): Promise<void> {
    const file = this.selectedFile();
    if (!file || this.queueState() === 'parsing' || this.queueState() === 'importing') return;

    this.errorMsg.set('');
    this.queueState.set('parsing');

    const fd = new FormData();
    fd.append('equinox_zip', file);

    try {
      const res = await firstValueFrom(this.http.post<ParseZipResponse>(this.bootstrap.siteUrl('/api/equinox-import/parse-zip'), fd));
      if (!res.ok) {
        this.queueState.set('idle');
        this.errorMsg.set(res.error || $localize`:@@equinox.parseError:Impossible d’analyser l’archive ZIP.`);
        return;
      }
      if (res.token_present === false) {
        this.queueState.set('idle');
        this.errorMsg.set($localize`:@@equinox.tokenMissing:Jeton API absent. Veuillez vous reconnecter.`);
        return;
      }
      this.dedupWarn.set(!!res.dedup_warn);
      this.items.set((res.decks ?? []).map((d, index) => ({ ...d, index, status: 'pending' })));
      this.queueState.set('importing');
      this.scheduleNext();
    } catch {
      this.queueState.set('idle');
      this.errorMsg.set($localize`:@@equinox.networkError:Erreur réseau pendant l’envoi du fichier.`);
    }
  }

  protected togglePause(): void {
    const st = this.queueState();
    if (st === 'importing') {
      this.queueState.set('paused');
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    } else if (st === 'paused') {
      this.queueState.set('importing');
      this.scheduleNext();
    }
  }

  protected cancelImport(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.queueState.set('cancelled');
  }

  protected retryItem(index: number): void {
    this.items.update((list) => list.map((it) => (it.index === index ? { ...it, status: 'pending', errorMsg: '' } : it)));
    if (this.queueState() === 'done' || this.queueState() === 'paused') {
      this.queueState.set('importing');
    }
    this.scheduleNext();
  }

  protected resetAll(): void {
    this.cancelImport();
    this.items.set([]);
    this.selectedFile.set(null);
    this.errorMsg.set('');
    this.dedupWarn.set(false);
    this.queueState.set('idle');
  }

  private scheduleNext(): void {
    if (this.queueState() !== 'importing') return;
    const next = this.items().find((i) => i.status === 'pending');
    if (!next) {
      const anyCurrent = this.items().some((i) => i.status === 'current');
      if (!anyCurrent) this.queueState.set('done');
      return;
    }
    const wait = Math.max(0, RATE_MS - (Date.now() - this.lastStart));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runItem(next);
    }, wait);
  }

  private async runItem(item: ImportItem): Promise<void> {
    if (this.queueState() !== 'importing') return;
    this.lastStart = Date.now();
    this.updateItem(item.index, { status: 'current' });

    try {
      const res = await firstValueFrom(
        this.http.post<ImportDeckResponse>(this.bootstrap.siteUrl('/api/equinox-import/import-deck'), {
          name: item.name,
          format: item.format,
          hero: item.hero,
          cards: item.cards,
          matching_ids: item.matching_ids ?? [],
        }),
      );
      if (res.ok && res.status === 'imported') {
        this.updateItem(item.index, { status: 'imported', importedId: res.id });
      } else if (res.ok && res.status === 'skip') {
        this.updateItem(item.index, { status: 'skip' });
      } else {
        this.updateItem(item.index, { status: 'error', errorMsg: res.error_msg || '' });
      }
    } catch {
      this.updateItem(item.index, { status: 'error', errorMsg: $localize`:@@equinox.itemFailed:Échec de l’import.` });
    }

    this.scheduleNext();
  }

  private updateItem(index: number, patch: Partial<ImportItem>): void {
    this.items.update((list) => list.map((it) => (it.index === index ? { ...it, ...patch } : it)));
  }
}
