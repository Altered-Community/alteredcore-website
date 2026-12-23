import { Component, computed, inject, input, model } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { hasControlOrBackslash, isSafeRelativePath, safeHttpUrl } from '../../../../core/http/safe-url';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openAdminMediaPicker } from './admin-media-picker-modal.overlay';

@Component({
  selector: 'app-admin-media-picker',
  imports: [AcButton, AcIcon],
  templateUrl: './admin-media-picker.html',
  styleUrl: './admin-media-picker.scss',
})
export class AdminMediaPicker {
  private readonly overlay = inject(AcOverlayService);
  private readonly bootstrap = inject(SiteBootstrapService);

  readonly value = model<string>('');
  readonly folder = input<string>('news');
  readonly allowFolderSwitch = input<boolean>(false);
  readonly canDelete = input<boolean>(true);
  readonly canUpload = input<boolean>(true);
  readonly disabled = input<boolean>(false);
  /** Original persisted path — if non-empty and `!canDelete()`, clearing the original image is blocked. */
  readonly originalValue = input<string>('');

  protected readonly previewUrl = computed(() => {
    const raw = this.value().trim();
    if (!raw || hasControlOrBackslash(raw) || raw.startsWith('//')) return null;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
      return safeHttpUrl(raw);
    }
    const candidate = raw.startsWith('/') ? raw : `/${raw}`;
    return isSafeRelativePath(candidate) ? this.bootstrap.siteUrl(candidate) : null;
  });

  protected readonly canClear = computed(() => {
    if (this.disabled()) return false;
    const raw = this.value().trim();
    if (!raw) return false;
    if (!this.canDelete() && this.originalValue().trim() && raw === this.originalValue().trim()) {
      return false;
    }
    return true;
  });

  protected async openPicker(): Promise<void> {
    if (this.disabled()) return;
    const picked = await firstValueFrom(
      openAdminMediaPicker(this.overlay, {
        folder: this.folder(),
        allowFolderSwitch: this.allowFolderSwitch(),
        canUpload: this.canUpload(),
        currentPath: this.value().trim() || undefined,
      }),
    );
    if (picked) {
      this.value.set(picked.path);
    }
  }

  protected clear(): void {
    if (!this.canClear()) return;
    this.value.set('');
  }
}
