import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Observable, firstValueFrom, of } from 'rxjs';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { COLLECTION_CSV_ZIP_PATH, parseCollectionCsv } from '../../shared/domain/collection-csv';
import { CollectionService, type CollectionSummary } from '../../shared/domain/collection.service';
import { storedFlag } from '../../../core/stored-flag';
import { readZipText } from '../../../core/zip';
import { AcButton } from '../../../ui/buttons';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { openConfirm } from '../../shared/confirm/confirm.overlay';

const DISCLAIMER_KEY = 'coll_disclaimer_ok';
/** Matches `MAX_FILE_BYTES` enforced by `core/zip.ts` (streaming inflation capped separately at 20 MB). */
const MAX_ZIP_BYTES = 50 * 1024 * 1024;

@Component({
  selector: 'app-collection-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue],
  templateUrl: './collection.page.html',
  styleUrl: './collection.page.scss',
  host: {
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
})
export class CollectionPage implements OnInit {
  private readonly coll = inject(CollectionService);
  protected readonly features = inject(FeatureAccess);
  private readonly overlay = inject(AcOverlayService);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;

  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);
  protected readonly summary = signal<CollectionSummary | null>(null);
  protected readonly text = signal('');
  protected readonly disclaimerAccepted = storedFlag(DISCLAIMER_KEY, this.readLegacyDisclaimer());
  protected readonly busy = signal(false);
  protected readonly zipFile = signal<File | null>(null);
  protected readonly zipBusy = signal(false);
  protected readonly confirming = signal(false);
  protected readonly anyBusy = computed(() => this.busy() || this.zipBusy() || this.confirming());
  protected readonly dirty = computed(() => {
    const s = this.summary();
    return Boolean(s?.enabled && this.text() !== (s.text ?? ''));
  });
  protected readonly zipStatus = signal<{ tone: 'info' | 'success' | 'danger'; text: string } | null>(null);
  protected readonly notice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);

  protected readonly textareaPh = '3 ALT_CORE_B_AX_01_C\n1 ALT_EOLE_B_LY_15_R';

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => {
      this.loadToken++;
    });
    void this.load();
  }

  canDeactivate(): Observable<boolean> {
    if (!this.dirty() && !this.busy() && !this.zipBusy()) return of(true);
    return openConfirm(this.overlay, {
      title: $localize`:@@collection.leaveTitle:Quitter sans enregistrer ?`,
      message: $localize`:@@collection.leaveMessage:Vous avez des modifications non enregistrées ou une opération en cours.`,
      confirmLabel: $localize`:@@common.leave:Quitter`,
      icon: 'triangle-alert',
      danger: true,
    });
  }

  private readLegacyDisclaimer(): boolean {
    try {
      return this.doc.defaultView?.localStorage.getItem(DISCLAIMER_KEY) === '1';
    } catch {
      return false;
    }
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.dirty() && !this.busy() && !this.zipBusy()) return;
    event.preventDefault();
  }

  protected async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading.set(true);
    this.loadError.set(false);
    this.notice.set(null);
    try {
      const res = await this.coll.getSummary();
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.summary.set(res);
      this.text.set(res.text ?? '');
    } catch {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.loadError.set(true);
      this.notice.set({ tone: 'danger', text: $localize`:@@collection.dbError:Impossible de charger votre collection.` });
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }

  protected acceptDisclaimer(): void {
    this.disclaimerAccepted.set(true);
  }

  protected onTextInput(event: Event): void {
    if (this.anyBusy()) return;
    const el = event.target;
    if (el instanceof HTMLTextAreaElement) this.text.set(el.value);
  }

  protected onZipPicked(event: Event): void {
    if (this.anyBusy()) return;
    const el = event.target;
    if (el instanceof HTMLInputElement) {
      this.zipFile.set(el.files?.[0] ?? null);
      this.zipStatus.set(null);
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.anyBusy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const res = await this.coll.saveText(this.text());
      this.summary.set(res);
      this.text.set(res.text ?? '');
      this.notice.set({ tone: 'success', text: $localize`:@@collection.savedOk:Collection enregistrée.` });
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@collection.saveErr:Impossible d'enregistrer votre collection.` });
    } finally {
      this.busy.set(false);
    }
  }

  protected async clear(): Promise<void> {
    if (this.anyBusy()) return;
    this.confirming.set(true);
    let ok: boolean;
    try {
      ok = await firstValueFrom(
        openConfirm(this.overlay, {
          title: $localize`:@@collection.clearBtn:Vider la collection`,
          message: $localize`:@@collection.clearConfirm:Vider toute votre collection ? Cette action est irréversible.`,
          confirmLabel: $localize`:@@collection.clearBtn:Vider la collection`,
          icon: 'trash-2',
          danger: true,
        }),
      );
    } finally {
      this.confirming.set(false);
    }
    if (!ok || this.anyBusy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const res = await this.coll.clearAll();
      this.summary.set(res);
      this.text.set('');
      this.notice.set({ tone: 'success', text: $localize`:@@collection.clearedOk:Collection vidée.` });
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@collection.clearErr:Impossible de vider votre collection.` });
    } finally {
      this.busy.set(false);
    }
  }

  protected async importZip(): Promise<void> {
    const file = this.zipFile();
    if (!file || this.anyBusy()) return;
    if (file.size > MAX_ZIP_BYTES) {
      this.zipStatus.set({ tone: 'danger', text: $localize`:@@collection.importErrSize:Le fichier ZIP doit faire moins de 50 Mo.` });
      return;
    }

    this.confirming.set(true);
    let ok: boolean;
    try {
      ok = await firstValueFrom(
        openConfirm(this.overlay, {
          title: $localize`:@@collection.importTitle:Importer depuis Altered.gg`,
          message: $localize`:@@collection.importConfirm:Ceci remplacera toute votre collection actuelle. Continuer ?`,
          confirmLabel: $localize`:@@collection.importBtn:Importer`,
          icon: 'upload',
          danger: true,
        }),
      );
    } finally {
      this.confirming.set(false);
    }
    if (!ok || this.anyBusy() || this.zipFile() !== file) return;

    this.zipBusy.set(true);
    this.zipStatus.set({ tone: 'info', text: $localize`:@@collection.importLoading:Importation…` });
    try {
      const csv = await readZipText(file, COLLECTION_CSV_ZIP_PATH);
      if (csv === null) {
        this.zipStatus.set({ tone: 'danger', text: $localize`:@@collection.importNoColl:Fichier clear/collection.csv introuvable dans ce ZIP.` });
        return;
      }
      const cards = parseCollectionCsv(csv);
      if (!cards.length) {
        this.zipStatus.set({ tone: 'danger', text: $localize`:@@collection.importEmptyCsv:Aucune carte valide trouvée dans clear/collection.csv.` });
        return;
      }
      const done = await this.coll.importEntries(cards);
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
