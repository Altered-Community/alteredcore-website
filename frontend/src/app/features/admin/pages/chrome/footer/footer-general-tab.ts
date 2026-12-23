import { Component, computed, inject, input, OnInit, output, signal, type WritableSignal } from '@angular/core';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton } from '../../../../../ui/buttons';
import { AcTextValue } from '../../../../../ui/fields';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';
import type { AdminFooterResponse } from '../../../core/admin.models';

@Component({
  selector: 'app-footer-general-tab',
  imports: [AcButton, AcTextValue],
  templateUrl: './footer-general-tab.html',
  styleUrl: './footer-general-tab.scss',
})
export class FooterGeneralTab implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);

  readonly tagline = input.required<AdminFooterResponse['tagline']>();
  readonly legal = input.required<AdminFooterResponse['legal']>();
  readonly canEdit = input.required<boolean>();
  readonly errorChange = output<string | null>();

  private readonly taglineSnapshot = signal<string | null>(null);
  private readonly legalSnapshot = signal<string | null>(null);
  private readonly savingSection = signal<'tagline' | 'legal' | null>(null);

  protected readonly taglineEn = signal('');
  protected readonly taglineFr = signal('');
  protected readonly rightsEn = signal('');
  protected readonly rightsFr = signal('');
  protected readonly fanLabelEn = signal('');
  protected readonly fanLabelFr = signal('');
  protected readonly unofficialEn = signal('');
  protected readonly unofficialFr = signal('');

  protected readonly busy = computed(() => this.savingSection() !== null);

  readonly isDirty = computed(() => {
    if (!this.canEdit()) return false;
    const tagline = this.taglineSnapshot();
    const legal = this.legalSnapshot();
    if (tagline !== null && this.currentTaglineSnapshot() !== tagline) return true;
    if (legal !== null && this.currentLegalSnapshot() !== legal) return true;
    return false;
  });

  ngOnInit(): void {
    const tagline = this.tagline();
    const legal = this.legal();
    this.taglineEn.set(tagline?.en ?? '');
    this.taglineFr.set(tagline?.fr ?? '');
    this.rightsEn.set(legal?.rightsEn ?? '');
    this.rightsFr.set(legal?.rightsFr ?? '');
    this.fanLabelEn.set(legal?.fanLabelEn ?? '');
    this.fanLabelFr.set(legal?.fanLabelFr ?? '');
    this.unofficialEn.set(legal?.unofficialEn ?? '');
    this.unofficialFr.set(legal?.unofficialFr ?? '');
    this.taglineSnapshot.set(this.currentTaglineSnapshot());
    this.legalSnapshot.set(this.currentLegalSnapshot());
  }

  protected onTextInput(target: WritableSignal<string>, event: Event): void {
    target.set((event.target as HTMLInputElement).value);
  }

  protected async saveTagline(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.busy()) return;
    this.savingSection.set('tagline');
    this.errorChange.emit(null);
    try {
      await this.api.saveFooterTagline(this.taglineEn().trim(), this.taglineFr().trim());
      this.taglineSnapshot.set(this.currentTaglineSnapshot());
      this.session.notify($localize`:@@admin.footerAdmin.taglineSaved:Slogan enregistré.`);
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.taglineError:Impossible d’enregistrer le slogan.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  protected async saveLegal(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.busy()) return;
    this.savingSection.set('legal');
    this.errorChange.emit(null);
    try {
      await this.api.saveFooterLegal({
        rightsEn: this.rightsEn().trim(),
        rightsFr: this.rightsFr().trim(),
        fanLabelEn: this.fanLabelEn().trim(),
        fanLabelFr: this.fanLabelFr().trim(),
        unofficialEn: this.unofficialEn().trim(),
        unofficialFr: this.unofficialFr().trim(),
      });
      this.legalSnapshot.set(this.currentLegalSnapshot());
      this.session.notify($localize`:@@admin.footerAdmin.legalSaved:Mentions légales enregistrées.`);
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.legalError:Impossible d’enregistrer les mentions légales.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  private currentTaglineSnapshot(): string {
    return JSON.stringify([this.taglineEn(), this.taglineFr()]);
  }

  private currentLegalSnapshot(): string {
    return JSON.stringify([
      this.rightsEn(),
      this.rightsFr(),
      this.fanLabelEn(),
      this.fanLabelFr(),
      this.unofficialEn(),
      this.unofficialFr(),
    ]);
  }
}
