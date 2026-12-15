import { Component, inject, signal } from '@angular/core';
import { extractApiError } from '../../../core/http/api-error';
import { SiteApiService } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayRef } from '../../../ui/overlay';

@Component({
  selector: 'app-submit-project-overlay',
  imports: [AcButton, AcIcon, AcTextValue],
  host: { class: 'ac-overlay-content' },
  templateUrl: './submit-project.overlay.html',
  styleUrl: './submit-project.overlay.scss',
})
export class SubmitProjectOverlay {
  private readonly ref = inject<AcOverlayRef<boolean>>(AcOverlayRef);
  private readonly api = inject(SiteApiService);

  protected readonly title = signal('');
  protected readonly url = signal('');
  protected readonly description = signal('');
  protected readonly contact = signal('');
  protected readonly screenshot = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly urlPh = 'https://…';
  protected readonly descPh = $localize`:@@projects.form.descPh:Courte description…`;
  protected readonly contactPh = $localize`:@@projects.form.contactPh:Nom, e-mail, Discord…`;
  protected readonly screenshotPh = 'https://…';

  protected update(targetSig: typeof this.title, event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      targetSig.set(el.value);
    }
  }

  protected cancel(): void {
    this.ref.close(false);
  }

  private isHttpUrl(raw: string): boolean {
    if (!/^https?:\/\//i.test(raw)) return false;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const title = this.title().trim();
    const url = this.url().trim();
    const description = this.description().trim();
    const contact = this.contact().trim();
    const screenshot = this.screenshot().trim();
    if (!title || !url || !contact) {
      this.error.set($localize`:@@login.error.empty:Veuillez remplir tous les champs.`);
      return;
    }
    if (!this.isHttpUrl(url) || (screenshot !== '' && !this.isHttpUrl(screenshot))) {
      this.error.set($localize`:@@projects.form.invalidUrl:Veuillez saisir une URL http(s) valide.`);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.submitProject({
        title,
        url,
        description,
        contact,
        screenshot,
      });
      if (res.ok) {
        this.ref.close(true);
      } else {
        this.error.set(res.error ?? $localize`:@@common.error:Une erreur est survenue.`);
      }
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@common.error:Une erreur est survenue.`));
    } finally {
      this.busy.set(false);
    }
  }
}
