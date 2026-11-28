import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { readZipText } from '../../../core/zip';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { openConfirm } from '../../shared/confirm/confirm.overlay';

interface CollectionSummary {
  enabled: boolean;
  lineCount: number;
  totalQty: number;
  byRarity: { C: number; R: number; E: number; U: number };
  updatedAt: string | null;
  text: string;
}

const DISCLAIMER_KEY = 'coll_disclaimer_ok';
const MAX_ZIP_BYTES = 500 * 1024;

function parseCollectionCsv(csv: string): { cardReference: string; quantity: number; isFoil: boolean }[] {
  const map = new Map<string, number>();
  const lines = csv.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || (i === 0 && /reference/i.test(line))) continue;
    const cols = line.split(/[;,]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const ref = cols.find((c) => /^ALT_[A-Z0-9_]+$/i.test(c))?.toUpperCase();
    if (!ref || ref.includes('FOILER')) continue;
    const qtyCol = cols.find((c) => /^\d+$/.test(c));
    const qty = qtyCol ? Math.min(99, Math.max(0, Number(qtyCol))) : 1;
    if (qty > 0) map.set(ref, Math.min(99, (map.get(ref) ?? 0) + qty));
  }
  return Array.from(map.entries()).map(([cardReference, quantity]) => ({
    cardReference,
    quantity,
    isFoil: false,
  }));
}

@Component({
  selector: 'app-collection-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './collection.page.html',
  styleUrl: './collection.page.scss',
})
export class CollectionPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly router = inject(Router);
  private readonly overlay = inject(AcOverlayService);
  private readonly doc = inject(DOCUMENT);

  protected readonly loading = signal(true);
  protected readonly summary = signal<CollectionSummary | null>(null);
  protected readonly text = signal('');
  protected readonly disclaimerAccepted = signal(false);
  protected readonly busy = signal(false);
  protected readonly zipFile = signal<File | null>(null);
  protected readonly zipBusy = signal(false);
  protected readonly zipStatus = signal<{ tone: 'info' | 'success' | 'danger'; text: string } | null>(null);
  protected readonly notice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);

  protected readonly textareaPh = '3 ALT_CORE_B_AX_01_C\n1 ALT_EOLE_B_LY_15_R';

  ngOnInit(): void {
    if (!this.auth.isLoggedIn()) {
      void this.router.navigate(['/pages/login'], { queryParams: { redirect: '/pages/collection' } });
      return;
    }
    try {
      this.disclaimerAccepted.set(this.doc.defaultView?.localStorage.getItem(DISCLAIMER_KEY) === '1');
    } catch {
      this.disclaimerAccepted.set(false);
    }
    void this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(this.http.get<CollectionSummary>(this.bootstrap.siteUrl('/api/cards/collection-import')));
      this.summary.set(res);
      this.text.set(res.text ?? '');
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@collection.dbError:Impossible de charger votre collection.` });
    } finally {
      this.loading.set(false);
    }
  }

  protected acceptDisclaimer(): void {
    try {
      this.doc.defaultView?.localStorage.setItem(DISCLAIMER_KEY, '1');
    } catch {
      /* noop */
    }
    this.disclaimerAccepted.set(true);
  }

  protected onTextInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLTextAreaElement) this.text.set(el.value);
  }

  protected onZipPicked(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) {
      this.zipFile.set(el.files?.[0] ?? null);
      this.zipStatus.set(null);
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const res = await firstValueFrom(
        this.http.post<CollectionSummary & { ok: boolean }>(this.bootstrap.siteUrl('/api/cards/collection-import'), {
          action: 'save',
          collection: this.text(),
        }),
      );
      this.summary.set(res);
      this.text.set(res.text ?? '');
      this.notice.set({ tone: 'success', text: $localize`:@@collection.savedOk:Collection enregistrée.` });
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@collection.dbError:Impossible de charger votre collection.` });
    } finally {
      this.busy.set(false);
    }
  }

  protected async clear(): Promise<void> {
    if (this.busy()) return;
    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@collection.clearBtn:Vider la collection`,
        message: $localize`:@@collection.clearConfirm:Vider toute votre collection ? Cette action est irréversible.`,
        confirmLabel: $localize`:@@collection.clearBtn:Vider la collection`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const res = await firstValueFrom(
        this.http.post<CollectionSummary & { ok: boolean }>(this.bootstrap.siteUrl('/api/cards/collection-import'), {
          action: 'clear',
        }),
      );
      this.summary.set(res);
      this.text.set('');
      this.notice.set({ tone: 'success', text: $localize`:@@collection.clearedOk:Collection vidée.` });
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@collection.dbError:Impossible de charger votre collection.` });
    } finally {
      this.busy.set(false);
    }
  }

  protected async importZip(): Promise<void> {
    const file = this.zipFile();
    if (!file || this.zipBusy()) return;
    if (file.size > MAX_ZIP_BYTES) {
      this.zipStatus.set({ tone: 'danger', text: $localize`:@@collection.importErrSize:Le fichier ZIP doit faire moins de 500 Ko.` });
      return;
    }

    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@collection.importTitle:Importer depuis Altered.gg`,
        message: $localize`:@@collection.importConfirm:Ceci remplacera toute votre collection actuelle. Continuer ?`,
        confirmLabel: $localize`:@@collection.importBtn:Importer`,
        icon: 'upload',
        danger: true,
      }),
    );
    if (!ok) return;

    this.zipBusy.set(true);
    this.zipStatus.set({ tone: 'info', text: $localize`:@@collection.importLoading:Importation…` });
    try {
      const csv = await readZipText(file, 'collection.csv');
      if (csv === null) {
        this.zipStatus.set({ tone: 'danger', text: $localize`:@@collection.importNoColl:Fichier clear/collection.csv introuvable dans ce ZIP.` });
        return;
      }
      const cards = parseCollectionCsv(csv);
      const url = this.bootstrap.siteUrl('/api/cards/collection-import');
      await firstValueFrom(this.http.post(url, { action: 'import_prepare' }));
      for (let i = 0; i < cards.length; i += 100) {
        await firstValueFrom(this.http.post(url, { action: 'import_batch', cards: cards.slice(i, i + 100) }));
      }
      const done = await firstValueFrom(this.http.post<CollectionSummary & { ok: boolean }>(url, { action: 'import_finish' }));
      this.summary.set(done);
      this.text.set(done.text ?? '');
      this.zipStatus.set({ tone: 'success', text: $localize`:@@collection.savedOk:Collection enregistrée.` });
    } catch {
      this.zipStatus.set({ tone: 'danger', text: $localize`:@@collection.importErr:L'importation a échoué. Veuillez réessayer.` });
    } finally {
      this.zipBusy.set(false);
    }
  }
}
