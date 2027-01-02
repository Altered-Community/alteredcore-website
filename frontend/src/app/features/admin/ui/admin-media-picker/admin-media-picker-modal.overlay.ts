import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcTabs, type AcTab } from '../../../../ui/nav';
import { AcOverlayRef, AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminMediaFile, AdminMediaFolder } from '../../core/admin.models';

export interface AdminMediaPickerModalData {
  folder: string;
  allowFolderSwitch?: boolean;
  canUpload?: boolean;
  currentPath?: string;
}

@Component({
  selector: 'app-admin-media-picker-modal',
  imports: [AcButton, AcIcon, AcTabs, AcTextValue],
  host: { class: 'ac-overlay-content' },
  templateUrl: './admin-media-picker-modal.overlay.html',
  styleUrl: './admin-media-picker-modal.overlay.scss',
})
export class AdminMediaPickerModal {
  private readonly api = inject(AdminApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly ref = inject<AcOverlayRef<AdminMediaFile | null, AdminMediaPickerModalData>>(AcOverlayRef);
  private loadSeq = 0;

  protected readonly activeTab = signal<'library' | 'upload'>('library');
  protected readonly folder = signal(this.ref.data.folder || 'editor');
  protected readonly folders = signal<AdminMediaFolder[]>([]);
  protected readonly images = signal<AdminMediaFile[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly selected = signal<AdminMediaFile | null>(null);

  protected readonly uploadFile = signal<File | null>(null);
  protected readonly uploadPreviewUrl = signal<string | null>(null);
  protected readonly uploading = signal(false);

  protected readonly tabs = computed<AcTab[]>(() => {
    const base: AcTab[] = [
      { id: 'library', label: $localize`:@@admin.mediaPicker.tabLibrary:Bibliothèque`, icon: 'images' },
    ];
    if (this.ref.data.canUpload !== false) {
      base.push({ id: 'upload', label: $localize`:@@admin.mediaPicker.tabUpload:Téléverser`, icon: 'upload' });
    }
    return base;
  });

  protected readonly filteredImages = computed(() => {
    const q = this.search().trim().toLowerCase();
    const list = this.images();
    if (!q) return list;
    return list.filter((img) => img.name.toLowerCase().includes(q));
  });

  protected readonly tabsLabel = $localize`:@@admin.mediaPicker.tabsAria:Source d’image`;
  protected readonly folderSelectAria = $localize`:@@admin.mediaPicker.folderSelectAria:Dossier de la bibliothèque`;
  protected readonly searchPlaceholder = $localize`:@@admin.mediaPicker.searchPlaceholder:Rechercher par nom de fichier…`;

  constructor() {
    this.destroyRef.onDestroy(() => {
      const prev = this.uploadPreviewUrl();
      if (prev) {
        URL.revokeObjectURL(prev);
        this.uploadPreviewUrl.set(null);
      }
    });
    if (this.ref.data.allowFolderSwitch) {
      void this.loadFolders();
    }
    effect(() => {
      const targetFolder = this.folder();
      untracked(() => {
        void this.loadFiles(targetFolder);
      });
    });
  }

  private async loadFolders(): Promise<void> {
    try {
      const res = await this.api.listMediaFolders();
      this.folders.set(res.folders);
    } catch {
      // Non-fatal: keep default folder only.
    }
  }

  protected async loadFiles(targetFolder: string): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listMediaFiles(targetFolder);
      if (seq !== this.loadSeq) return;
      this.images.set(res.images);
      const current = this.ref.data.currentPath;
      if (current && !this.selected()) {
        const match = res.images.find((i) => i.path === current || i.url === current);
        if (match) this.selected.set(match);
      }
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(extractApiError(err, $localize`:@@admin.mediaPicker.loadError:Impossible de charger les médias.`));
      this.images.set([]);
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onFolderChange(event: Event): void {
    const sel = event.target as HTMLSelectElement;
    this.selected.set(null);
    this.folder.set(sel.value);
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected onTabChange(id: string): void {
    this.activeTab.set(id === 'upload' ? 'upload' : 'library');
  }

  protected select(img: AdminMediaFile): void {
    this.selected.set(img);
  }

  protected confirmSelection(img?: AdminMediaFile): void {
    const picked = img ?? this.selected();
    if (!picked) return;
    this.ref.close(picked);
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.setUploadFile(file);
  }

  private setUploadFile(file: File | null): void {
    const prev = this.uploadPreviewUrl();
    if (prev) URL.revokeObjectURL(prev);
    this.uploadFile.set(file);
    this.uploadPreviewUrl.set(file ? URL.createObjectURL(file) : null);
    this.error.set(null);
  }

  protected async submitUpload(): Promise<void> {
    const file = this.uploadFile();
    if (!file || this.uploading()) return;
    this.uploading.set(true);
    this.error.set(null);
    try {
      const created = await this.api.uploadMediaFile(this.folder(), file);
      const prev = this.uploadPreviewUrl();
      if (prev) {
        URL.revokeObjectURL(prev);
        this.uploadPreviewUrl.set(null);
      }
      this.ref.close(created);
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@admin.mediaPicker.uploadError:Échec du téléversement.`));
    } finally {
      this.uploading.set(false);
    }
  }
}

export function openAdminMediaPicker(
  overlay: AcOverlayService,
  data: AdminMediaPickerModalData,
): Observable<AdminMediaFile | null> {
  return overlay
    .open<AdminMediaPickerModal, AdminMediaFile | null, AdminMediaPickerModalData>(AdminMediaPickerModal, {
      title: $localize`:@@admin.mediaPicker.title:Choisir une image`,
      data,
      width: 780,
      height: 'fill',
    })
    .afterClosed.pipe(map((res) => res ?? null));
}
