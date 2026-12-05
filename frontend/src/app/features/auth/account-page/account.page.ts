import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { LocaleService } from '../../../core/i18n/locale.service';
import { SiteApiService, type SiteAccountPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { openConfirm } from '../../shared/confirm/confirm.overlay';

export type AccountNewsletterPayload = SiteAccountPayload['newsletter'] & {
  emailFull?: string;
};

export interface AccountPayload extends Omit<SiteAccountPayload, 'newsletter'> {
  emailFull?: string;
  newsletter: AccountNewsletterPayload;
}

let nextEmailTooltipId = 0;

@Component({
  selector: 'app-account-page',
  imports: [AcButton, AcIcon],
  templateUrl: './account.page.html',
  styleUrl: './account.page.scss',
})
export class AccountPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(SiteApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly locale = inject(LocaleService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly overlay = inject(AcOverlayService);

  private readonly tooltipUid = ++nextEmailTooltipId;
  protected readonly profileEmailTooltipId = `account-profile-email-tip-${this.tooltipUid}`;
  protected readonly newsletterEmailTooltipId = `account-newsletter-email-tip-${this.tooltipUid}`;

  protected readonly loading = signal(true);
  protected readonly account = signal<AccountPayload | null>(null);
  protected readonly langPref = signal('');
  protected readonly saving = signal(false);
  protected readonly nlBusy = signal(false);
  protected readonly deleting = signal(false);
  protected readonly notice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);
  protected readonly userEmail = computed(() => this.bootstrap.user()?.email ?? '');
  protected readonly profileFullEmail = computed(() => this.account()?.emailFull || this.userEmail());
  protected readonly newsletterFullEmail = computed(
    () => this.account()?.newsletter.emailFull || this.account()?.emailFull || this.userEmail(),
  );

  ngOnInit(): void {
    const plus = this.route.snapshot.queryParamMap.has('plus');
    void this.load(plus);
  }

  private async load(plus: boolean): Promise<void> {
    this.loading.set(true);
    try {
      const res = await this.api.getAccount(plus);
      this.account.set(res);
      this.langPref.set(res.langPref);
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@common.error:Une erreur est survenue.` });
    } finally {
      this.loading.set(false);
    }
  }

  protected onLangChange(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement) this.langPref.set(el.value);
  }

  protected async savePreferences(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving()) return;
    this.saving.set(true);
    this.notice.set(null);
    try {
      await this.locale.saveAccountPreference(this.langPref());
      this.notice.set({ tone: 'success', text: $localize`:@@account.saved:Préférences enregistrées.` });
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@common.error:Une erreur est survenue.` });
    } finally {
      this.saving.set(false);
    }
  }

  protected async toggleNewsletter(subscribe: boolean): Promise<void> {
    if (this.nlBusy()) return;
    this.nlBusy.set(true);
    this.notice.set(null);
    try {
      const res = await this.api.toggleNewsletterAccount(subscribe);
      const cur = this.account();
      if (cur && res.ok) {
        this.account.set({
          ...cur,
          newsletter: { ...cur.newsletter, subscribed: res.subscribed },
        });
        this.notice.set({
          tone: 'success',
          text: subscribe
            ? $localize`:@@account.newsletter.subscribed:Vous êtes inscrit à la newsletter.`
            : $localize`:@@account.newsletter.unsubscribed:Vous êtes désinscrit de la newsletter.`,
        });
      }
    } catch {
      this.notice.set({
        tone: 'danger',
        text: $localize`:@@account.newsletter.error:Le service de newsletter n'a pas répondu. Réessayez plus tard.`,
      });
    } finally {
      this.nlBusy.set(false);
    }
  }

  protected async confirmDelete(): Promise<void> {
    if (this.deleting()) return;
    const extraNote = this.account()?.hasKcSub
      ? ` ${$localize`:@@account.delete.kcNote:Votre compte Altered (altered.gg) ne sera pas affecté.`}`
      : '';
    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@account.delete.title:Supprimer le compte`,
        message: `${$localize`:@@account.delete.confirm:Cela supprimera définitivement votre compte sur ce site. Cette action est irréversible.`}${extraNote}`,
        confirmLabel: $localize`:@@account.delete.confirmBtn:Oui, supprimer mon compte`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;
    this.deleting.set(true);
    try {
      await this.auth.deleteAccount();
      void this.router.navigateByUrl('/');
    } catch {
      this.notice.set({ tone: 'danger', text: $localize`:@@common.error:Une erreur est survenue.` });
      this.deleting.set(false);
    }
  }
}
