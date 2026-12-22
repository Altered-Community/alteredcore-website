import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../core/http/api-error';
import { LocaleService } from '../../../core/i18n/locale.service';
import { SiteApiService, type SiteAccountPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcSelect, type AcOption } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { openConfirm } from '../../shared/confirm/confirm.overlay';

export type AccountNewsletterPayload = SiteAccountPayload['newsletter'] & {
  emailFull?: string;
  pending?: boolean;
  status?: string;
};

export interface AccountPayload extends Omit<SiteAccountPayload, 'newsletter'> {
  emailFull?: string;
  canDelete?: boolean;
  newsletter: AccountNewsletterPayload;
}

let nextEmailTooltipId = 0;

@Component({
  selector: 'app-account-page',
  imports: [AcButton, AcIcon, AcSelect],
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
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;
  private lastPlus = false;
  private confirmOpen = false;

  private readonly tooltipUid = ++nextEmailTooltipId;
  protected readonly profileEmailTooltipId = `account-profile-email-tip-${this.tooltipUid}`;
  protected readonly newsletterEmailTooltipId = `account-newsletter-email-tip-${this.tooltipUid}`;

  protected readonly loading = signal(true);
  protected readonly account = signal<AccountPayload | null>(null);
  protected readonly langPref = signal('');
  protected readonly langOptions: AcOption[] = [
    { value: '', label: $localize`:@@account.langAuto:Auto (navigateur)` },
    { value: 'en', label: '🇬🇧 English' },
    { value: 'fr', label: '🇫🇷 Français' },
    { value: 'es', label: '🇪🇸 Español' },
    { value: 'it', label: '🇮🇹 Italiano' },
    { value: 'de', label: '🇩🇪 Deutsch' },
  ];
  protected readonly saving = signal(false);
  protected readonly nlBusy = signal(false);
  protected readonly deleting = signal(false);
  protected readonly notice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);
  protected readonly userEmail = computed(() => this.bootstrap.user()?.email ?? '');
  protected readonly profileFullEmail = computed(() => this.account()?.emailFull || this.userEmail());
  protected readonly newsletterFullEmail = computed(() => {
    const a = this.account();
    if (!a) return '';
    if (a.newsletter.emailFull) return a.newsletter.emailFull;
    if (a.newsletter.emailMasked && a.emailMasked && a.newsletter.emailMasked !== a.emailMasked) {
      return '';
    }
    return a.emailFull || this.userEmail();
  });
  protected readonly newsletterPending = computed(() => {
    const nl = this.account()?.newsletter;
    return Boolean(nl && (nl.pending === true || nl.status === 'pending'));
  });
  protected readonly canDeleteAccount = computed(() => {
    const a = this.account();
    if (!a) return false;
    if (a.canDelete === false) return false;
    return a.accountType !== 'local_admin';
  });

  ngOnInit(): void {
    if (this.route.queryParamMap) {
      this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
        this.lastPlus = params.has('plus');
        void this.load(this.lastPlus);
      });
    } else {
      this.lastPlus = this.route.snapshot.queryParamMap.has('plus');
      void this.load(this.lastPlus);
    }
  }

  protected reload(): void {
    this.notice.set(null);
    void this.load(this.lastPlus);
  }

  private async load(plus: boolean): Promise<void> {
    const token = ++this.loadToken;
    this.loading.set(true);
    try {
      const res = await this.api.getAccount(plus);
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.account.set(res);
      this.langPref.set(res.langPref);
    } catch {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.notice.set({ tone: 'danger', text: $localize`:@@common.error:Une erreur est survenue.` });
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }

  protected onLangChange(value: string): void {
    this.langPref.set(value);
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
      const res = (await this.api.toggleNewsletterAccount(subscribe)) as {
        ok: boolean;
        subscribed: boolean;
        pending?: boolean;
        status?: string;
        error?: string;
      };
      if (this.destroyRef.destroyed) return;
      const cur = this.account();
      if (cur && res.ok) {
        const isPending = res.status === 'pending' || res.pending === true;
        const isSubscribed = !isPending && Boolean(res.subscribed);
        this.account.set({
          ...cur,
          newsletter: {
            ...cur.newsletter,
            subscribed: isSubscribed,
            pending: isPending,
            status: res.status ?? (isPending ? 'pending' : isSubscribed ? 'subscribed' : 'unsubscribed'),
          },
        });
        this.notice.set({
          tone: 'success',
          text: isPending
            ? $localize`:@@account.newsletter.pending:Inscription en attente de confirmation. Vérifiez votre boîte mail.`
            : isSubscribed
              ? $localize`:@@account.newsletter.subscribed:Vous êtes inscrit à la newsletter.`
              : $localize`:@@account.newsletter.unsubscribed:Vous êtes désinscrit de la newsletter.`,
        });
      } else if (!res.ok) {
        this.notice.set({
          tone: 'danger',
          text: res.error ?? $localize`:@@account.newsletter.error:Le service de newsletter n'a pas répondu. Réessayez plus tard.`,
        });
      }
    } catch {
      if (this.destroyRef.destroyed) return;
      this.notice.set({
        tone: 'danger',
        text: $localize`:@@account.newsletter.error:Le service de newsletter n'a pas répondu. Réessayez plus tard.`,
      });
    } finally {
      if (!this.destroyRef.destroyed) this.nlBusy.set(false);
    }
  }

  protected async confirmDelete(): Promise<void> {
    if (!this.canDeleteAccount() || this.deleting() || this.confirmOpen) return;
    this.confirmOpen = true;
    const extraNote = this.account()?.hasKcSub
      ? ` ${$localize`:@@account.delete.kcNote:Votre compte Altered (altered.gg) ne sera pas affecté.`}`
      : '';
    let ok: boolean;
    try {
      ok = await firstValueFrom(
        openConfirm(this.overlay, {
          title: $localize`:@@account.delete.title:Supprimer le compte`,
          message: `${$localize`:@@account.delete.confirm:Cela supprimera définitivement votre compte sur ce site. Cette action est irréversible.`}${extraNote}`,
          confirmLabel: $localize`:@@account.delete.confirmBtn:Oui, supprimer mon compte`,
          icon: 'trash-2',
          danger: true,
        }),
      );
    } finally {
      this.confirmOpen = false;
    }
    if (!ok || this.destroyRef.destroyed) return;
    this.deleting.set(true);
    try {
      const res = await this.auth.deleteAccount();
      if (this.destroyRef.destroyed) return;
      if (res.ok) {
        void this.router.navigateByUrl('/');
      } else {
        const errMsg = (res as { ok: boolean; error?: string }).error;
        this.notice.set({
          tone: 'danger',
          text: errMsg || $localize`:@@common.error:Une erreur est survenue.`,
        });
        this.deleting.set(false);
      }
    } catch (err: unknown) {
      if (this.destroyRef.destroyed) return;
      this.notice.set({
        tone: 'danger',
        text: extractApiError(err, $localize`:@@common.error:Une erreur est survenue.`),
      });
      this.deleting.set(false);
    }
  }
}
