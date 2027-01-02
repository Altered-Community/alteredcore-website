import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { formatByteSize } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminMediaFile, AdminMediaFolder } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

function sanitizeFolderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

@Component({
  selector: 'app-admin-media-library-page',
  imports: [AcButton, AcIconButton, AcIcon, AcTextValue, AdminPageHeader],
  templateUrl: './media-library.page.html',
  styleUrl: './media-library.page.scss',
})
export class AdminMediaLibraryPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
  private readonly destroyRef = inject(DestroyRef);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  private foldersSeq = 0;
  private imagesSeq = 0;

  protected readonly folders = signal<AdminMediaFolder[]>([]);
  protected readonly activeFolder = signal('');
  protected readonly images = signal<AdminMediaFile[]>([]);

  protected readonly loadingFolders = signal(true);
  protected readonly loadingImages = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly showNewFolder = signal(false);
  protected readonly newFolderName = signal('');
  protected readonly folderError = signal<string | null>(null);
  protected readonly creatingFolder = signal(false);

  protected readonly dragOver = signal(false);
  protected readonly uploading = signal(false);
  protected readonly uploadPercent = signal(0);
  protected readonly uploadStatus = signal('');

  protected readonly copiedPath = signal<string | null>(null);
  protected readonly deletingPath = signal<string | null>(null);

  protected readonly canCreate = computed(() => this.session.canCreate('media'));
  protected readonly canDelete = computed(() => this.session.canDelete('media'));

  protected readonly pageTitle = $localize`:@@admin.media.title:Médiathèque`;
  protected readonly folderPlaceholder = $localize`:@@admin.media.folderPlaceholder:nom-du-dossier (a-z, 0-9, - _)`;
  protected readonly foldersAria = $localize`:@@admin.media.foldersAria:Dossiers de la médiathèque`;
  protected readonly openImageLabel = $localize`:@@admin.media.actionOpen:Ouvrir l’image`;
  protected readonly copyUrlLabel = $localize`:@@admin.media.actionCopy:Copier l’URL`;
  protected readonly copiedLabel = $localize`:@@admin.media.actionCopied:URL copiée`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.copiedTimer !== null) {
        clearTimeout(this.copiedTimer);
        this.copiedTimer = null;
      }
    });
    void this.loadFolders();
  }

  protected async loadFolders(selectTarget?: string): Promise<void> {
    const seq = ++this.foldersSeq;
    this.loadingFolders.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listMediaFolders();
      if (seq !== this.foldersSeq) return;
      this.folders.set(res.folders);
      if (res.folders.length === 0) {
        this.imagesSeq++;
        this.activeFolder.set('');
        this.images.set([]);
        this.loadingImages.set(false);
        return;
      }
      const next =
        selectTarget && res.folders.some((f) => f.name === selectTarget)
          ? selectTarget
          : this.activeFolder() && res.folders.some((f) => f.name === this.activeFolder())
            ? this.activeFolder()
            : res.folders[0].name;
      await this.selectFolder(next);
    } catch (err: unknown) {
      if (seq !== this.foldersSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.media.loadFoldersError:Impossible de charger les dossiers.`),
      );
    } finally {
      if (seq === this.foldersSeq) {
        this.loadingFolders.set(false);
      }
    }
  }

  protected async refreshFolderCounts(): Promise<void> {
    const seq = this.foldersSeq;
    try {
      const res = await this.api.listMediaFolders();
      if (seq !== this.foldersSeq) return;
      this.folders.set(res.folders);
    } catch {
      // Non-fatal count refresh error.
    }
  }

  protected async selectFolder(name: string): Promise<void> {
    const seq = ++this.imagesSeq;
    this.activeFolder.set(name);
    this.loadingImages.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listMediaFiles(name);
      if (seq !== this.imagesSeq) return;
      this.images.set(res.images);
    } catch (err: unknown) {
      if (seq !== this.imagesSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.media.loadFilesError:Impossible de charger les images du dossier.`),
      );
      this.images.set([]);
    } finally {
      if (seq === this.imagesSeq) {
        this.loadingImages.set(false);
      }
    }
  }

  protected toggleNewFolder(): void {
    this.showNewFolder.update((v) => !v);
    this.newFolderName.set('');
    this.folderError.set(null);
  }

  protected onNewFolderInput(event: Event): void {
    this.newFolderName.set((event.target as HTMLInputElement).value);
    this.folderError.set(null);
  }

  protected async createFolder(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canCreate() || this.creatingFolder()) return;

    const clean = sanitizeFolderName(this.newFolderName());
    if (!clean) {
      this.folderError.set(
        $localize`:@@admin.media.errFolderName:Nom de dossier invalide (lettres minuscules, chiffres, tirets ou underscores).`,
      );
      return;
    }

    this.creatingFolder.set(true);
    this.folderError.set(null);
    try {
      const res = await this.api.createMediaFolder(clean);
      this.showNewFolder.set(false);
      this.newFolderName.set('');
      this.session.notify($localize`:@@admin.media.folderCreated:Dossier créé.`);
      await this.loadFolders(res.folder);
    } catch (err: unknown) {
      this.folderError.set(
        extractApiError(err, $localize`:@@admin.media.createFolderError:Impossible de créer le dossier.`),
      );
    } finally {
      this.creatingFolder.set(false);
    }
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (this.canCreate() && this.activeFolder()) {
      this.dragOver.set(true);
    }
  }

  protected onDragLeave(): void {
    this.dragOver.set(false);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    if (!this.canCreate()) return;
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      void this.uploadFiles(Array.from(files));
    }
  }

  protected onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const list = Array.from(input.files);
      input.value = '';
      void this.uploadFiles(list);
    }
  }

  protected async uploadFiles(files: File[]): Promise<void> {
    const folder = this.activeFolder();
    if (!folder || !this.canCreate() || this.uploading() || files.length === 0) return;

    this.uploading.set(true);
    this.uploadPercent.set(0);
    let uploaded = 0;
    let failed = 0;
    const failureReasons: string[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const idx = i + 1;
        const total = files.length;
        const filename = file.name;
        this.uploadStatus.set(
          $localize`:@@admin.media.uploadingFile:Téléversement de ${filename}:name: (${idx}:index:/${total}:total:)…`,
        );
        this.uploadPercent.set(Math.round((i / files.length) * 100));
        try {
          await this.api.uploadMediaFile(folder, file);
          uploaded++;
        } catch (err: unknown) {
          failed++;
          const detail = extractApiError(err, '');
          if (detail && !failureReasons.includes(detail)) {
            failureReasons.push(detail);
          }
        }
      }
      this.uploadPercent.set(100);

      const reasonSuffix = failureReasons.length > 0 ? ` ${failureReasons.join(' — ')}` : '';
      if (failed > 0 && uploaded > 0) {
        this.session.notify(
          `${$localize`:@@admin.media.uploadPartial:${uploaded}:ok: fichier(s) téléversé(s), ${failed}:failed: échec(s).`}${reasonSuffix}`,
          'warning',
        );
      } else if (failed > 0) {
        this.session.notify(
          `${$localize`:@@admin.media.uploadAllFailed:Échec du téléversement (${failed}:failed: fichier(s)).`}${reasonSuffix}`,
          'danger',
        );
      } else {
        this.session.notify(
          $localize`:@@admin.media.uploadDone:${uploaded}:count: fichier(s) téléversé(s).`,
        );
      }

      await Promise.all([
        this.activeFolder() === folder ? this.selectFolder(folder) : Promise.resolve(),
        this.refreshFolderCounts(),
      ]);
    } finally {
      this.uploading.set(false);
      this.uploadStatus.set('');
      this.uploadPercent.set(0);
    }
  }

  protected async copyUrl(img: AdminMediaFile): Promise<void> {
    try {
      await navigator.clipboard.writeText(img.url);
      this.copiedPath.set(img.path);
      this.session.notify($localize`:@@admin.media.urlCopiedToast:URL copiée dans le presse-papiers.`, 'info');
      if (this.copiedTimer !== null) {
        clearTimeout(this.copiedTimer);
      }
      this.copiedTimer = setTimeout(() => {
        this.copiedTimer = null;
        if (this.copiedPath() === img.path) {
          this.copiedPath.set(null);
        }
      }, 1500);
    } catch {
      this.session.notify($localize`:@@admin.media.copyError:Impossible de copier l’URL.`, 'danger');
    }
  }

  protected async deleteImage(img: AdminMediaFile): Promise<void> {
    const folder = this.activeFolder();
    if (!folder || !this.canDelete() || this.deletingPath() !== null) return;

    const filename = img.name;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.media.deleteTitle:Supprimer l’image`,
        message: $localize`:@@admin.media.deleteMessage:Supprimer définitivement « ${filename}:name: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.deletingPath.set(img.path);
    try {
      await this.api.deleteMediaFile(folder, img.name);
      if (this.activeFolder() === folder) {
        this.images.update((list) => list.filter((it) => it.path !== img.path));
      }
      this.session.notify($localize`:@@admin.media.deleted:Image supprimée.`);
      await this.refreshFolderCounts();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.media.deleteError:Impossible de supprimer l’image.`),
        'danger',
      );
    } finally {
      this.deletingPath.set(null);
    }
  }

  protected fmtSize(bytes: number): string {
    return formatByteSize(bytes);
  }
}
