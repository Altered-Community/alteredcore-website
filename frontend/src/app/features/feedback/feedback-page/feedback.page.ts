import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../core/http/api-error';
import { SiteApiService, type SiteFeedbackStatusPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

type FeedbackType = 'bug' | 'feature' | 'question';
type FeedbackSvc = 'general' | 'card-search' | 'deckbuilder' | 'collection' | 'other';

@Component({
  selector: 'app-feedback-page',
  imports: [AcButton, AcIcon],
  templateUrl: './feedback.page.html',
  styleUrl: './feedback.page.scss',
})
export class FeedbackPage implements OnInit {
  private readonly api = inject(SiteApiService);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly loading = signal(true);
  protected readonly status = signal<SiteFeedbackStatusPayload | null>(null);
  protected readonly type = signal<FeedbackType>('bug');
  protected readonly service = signal<FeedbackSvc>('general');
  protected readonly title = signal('');
  protected readonly description = signal('');
  protected readonly link = signal('');
  protected readonly honeypot = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly issueUrl = signal<string | null>(null);

  protected readonly waitMinutes = computed(() => {
    const secs = this.status()?.waitSecondsLeft ?? 0;
    return Math.max(1, Math.ceil(secs / 60));
  });

  protected readonly browseIssuesUrl = computed(() => {
    const repo = this.status()?.githubRepo;
    return repo ? `https://github.com/${repo}/issues` : '';
  });

  protected readonly myIssuesUrl = computed(() => {
    const repo = this.status()?.githubRepo;
    const username = this.bootstrap.user()?.username?.trim() ?? '';
    return repo && username ? `https://github.com/${repo}/issues?q=is%3Aissue%20${encodeURIComponent(username)}` : '';
  });

  protected readonly titlePlaceholder = $localize`:@@feedback.titlePh:Résumez votre demande en une phrase`;
  protected readonly descPlaceholder = $localize`:@@feedback.descPh:Décrivez le problème ou l'idée en détail…`;
  protected readonly linkPlaceholder = $localize`:@@feedback.linkPh:URL, ID de deck, référence de carte… (optionnel)`;

  ngOnInit(): void {
    void this.loadStatus();
  }

  private async loadStatus(): Promise<void> {
    this.loading.set(true);
    try {
      this.status.set(await this.api.getFeedbackStatus());
    } catch {
      this.error.set($localize`:@@common.error:Une erreur est survenue.`);
    } finally {
      this.loading.set(false);
    }
  }

  protected onSelectType(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement) this.type.set(el.value as FeedbackType);
  }

  protected onSelectService(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement) this.service.set(el.value as FeedbackSvc);
  }

  protected onTextInput(target: typeof this.title, event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      target.set(el.value);
    }
  }

  protected resetForm(): void {
    this.issueUrl.set(null);
    this.error.set(null);
    this.title.set('');
    this.description.set('');
    this.link.set('');
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.status()?.isRateLimited) return;
    if (this.honeypot()) return;

    const t = this.title().trim();
    const d = this.description().trim();
    if (t.length < 5 || t.length > 100) {
      this.error.set($localize`:@@feedback.err.titleLen:Le titre doit contenir entre 5 et 100 caractères.`);
      return;
    }
    if (d.length < 20) {
      this.error.set($localize`:@@feedback.err.descLen:La description doit contenir au moins 20 caractères.`);
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.api.submitFeedback({
        type: this.type(),
        service: this.service(),
        title: t,
        description: d,
        link: this.link().trim(),
      });
      if (res.ok) {
        this.issueUrl.set(res.issueUrl ?? '');
        const prev = this.status();
        const wait = res.waitSecondsLeft ?? 600;
        this.status.set({
          githubRepo: prev?.githubRepo ?? '',
          isRateLimited: wait > 0,
          waitSecondsLeft: wait,
        });
      } else {
        this.error.set(res.error ?? $localize`:@@feedback.err.api:Une erreur est survenue lors de la soumission.`);
      }
    } catch (err: unknown) {
      if (err instanceof HttpErrorResponse && err.status === 429) {
        const body = err.error as { waitSecondsLeft?: unknown } | null;
        const wait = typeof body?.waitSecondsLeft === 'number' && body.waitSecondsLeft > 0 ? body.waitSecondsLeft : 600;
        this.status.set({
          githubRepo: this.status()?.githubRepo ?? '',
          isRateLimited: true,
          waitSecondsLeft: wait,
        });
      }
      this.error.set(extractApiError(err, $localize`:@@feedback.err.api:Une erreur est survenue lors de la soumission.`));
    } finally {
      this.busy.set(false);
    }
  }
}
