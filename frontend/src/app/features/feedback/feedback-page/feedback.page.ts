import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../core/http/api-error';
import { SiteApiService, type SiteFeedbackStatusPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcSelect, AcTextValue, type AcOption } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';

type FeedbackType = 'bug' | 'feature' | 'question';
type FeedbackStatusPayload = SiteFeedbackStatusPayload & { services?: string[] };

const VALID_TYPES: readonly FeedbackType[] = ['bug', 'feature', 'question'];
const DEFAULT_SERVICES: readonly string[] = ['general', 'card-search', 'deckbuilder', 'collection', 'other'];
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function serviceLabel(key: string): string {
  switch (key) {
    case 'general':
      return $localize`:@@feedback.svc.general:Général`;
    case 'card-search':
      return $localize`:@@feedback.svc.cardSearch:Recherche de Cartes`;
    case 'deckbuilder':
      return $localize`:@@feedback.svc.deckbuilder:Deckbuilder`;
    case 'collection':
      return $localize`:@@feedback.svc.collection:Collection`;
    case 'other':
      return $localize`:@@feedback.svc.other:Autres`;
    default:
      return key;
  }
}

@Component({
  selector: 'app-feedback-page',
  imports: [NgTemplateOutlet, AcButton, AcIcon, AcSelect, AcTextValue],
  templateUrl: './feedback.page.html',
  styleUrl: './feedback.page.scss',
})
export class FeedbackPage implements OnInit {
  private readonly api = inject(SiteApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly status = signal<FeedbackStatusPayload | null>(null);
  protected readonly type = signal<FeedbackType>('bug');
  protected readonly service = signal<string>('general');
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

  protected readonly hasDraft = computed(
    () => this.title().trim().length > 0 || this.description().trim().length > 0 || this.link().trim().length > 0,
  );

  protected readonly typeOptions: AcOption<FeedbackType>[] = [
    { value: 'bug', label: $localize`:@@feedback.type.bug:Signalement de bug` },
    { value: 'feature', label: $localize`:@@feedback.type.feature:Proposition de fonctionnalité` },
    { value: 'question', label: $localize`:@@feedback.type.question:Question` },
  ];

  protected readonly serviceOptions = computed<AcOption[]>(() => {
    const raw = this.status()?.services;
    const keys =
      Array.isArray(raw) && raw.length > 0
        ? raw.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : DEFAULT_SERVICES;
    const list = keys.length > 0 ? keys : DEFAULT_SERVICES;
    return list.map((value) => ({ value, label: serviceLabel(value) }));
  });

  protected readonly safeGithubRepo = computed(() => {
    const repo = this.status()?.githubRepo?.trim() ?? '';
    return GITHUB_REPO_RE.test(repo) ? repo : '';
  });

  protected readonly browseIssuesUrl = computed(() => {
    const repo = this.safeGithubRepo();
    return repo ? `https://github.com/${repo}/issues` : '';
  });

  protected readonly myIssuesUrl = computed(() => {
    const repo = this.safeGithubRepo();
    const username = this.bootstrap.user()?.username?.trim() ?? '';
    return repo && username ? `https://github.com/${repo}/issues?q=is%3Aissue%20${encodeURIComponent(username)}` : '';
  });

  protected readonly titlePlaceholder = $localize`:@@feedback.titlePh:Résumez votre demande en une phrase`;
  protected readonly descPlaceholder = $localize`:@@feedback.descPh:Décrivez le problème ou l'idée en détail…`;
  protected readonly linkPlaceholder = $localize`:@@feedback.linkPh:URL, ID de deck, référence de carte… (optionnel)`;

  ngOnInit(): void {
    void this.loadStatus();
  }

  protected async loadStatus(): Promise<void> {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set(null);
    try {
      const res = (await this.api.getFeedbackStatus()) as FeedbackStatusPayload;
      if (this.destroyRef.destroyed) return;
      this.status.set(res);
      const allowed = this.serviceOptions().map((o) => o.value);
      if (allowed.length > 0 && !allowed.includes(this.service())) {
        this.service.set(allowed[0]);
      }
    } catch {
      if (this.destroyRef.destroyed) return;
      this.loadFailed.set(true);
      this.error.set($localize`:@@common.error:Une erreur est survenue.`);
    } finally {
      if (!this.destroyRef.destroyed) this.loading.set(false);
    }
  }

  protected onSelectType(value: string): void {
    if ((VALID_TYPES as readonly string[]).includes(value)) {
      this.type.set(value as FeedbackType);
    }
  }

  protected onSelectService(value: string): void {
    if (this.serviceOptions().some((o) => o.value === value)) {
      this.service.set(value);
    }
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
      const payload = {
        type: this.type(),
        service: this.service(),
        title: t,
        description: d,
        link: this.link().trim(),
        _hp: this.honeypot(),
      };
      const res = await this.api.submitFeedback(payload as Parameters<SiteApiService['submitFeedback']>[0]);
      if (this.destroyRef.destroyed) return;
      if (res.ok) {
        this.issueUrl.set(res.issueUrl ?? '');
        const prev = this.status();
        const wait = res.waitSecondsLeft ?? 600;
        this.status.set({
          githubRepo: prev?.githubRepo ?? '',
          services: prev?.services,
          isRateLimited: wait > 0,
          waitSecondsLeft: wait,
        });
      } else {
        this.error.set(res.error ?? $localize`:@@feedback.err.api:Une erreur est survenue lors de la soumission.`);
      }
    } catch (err: unknown) {
      if (this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status === 429) {
        const prev = this.status();
        const body = err.error as { waitSecondsLeft?: unknown } | null;
        const wait = typeof body?.waitSecondsLeft === 'number' && body.waitSecondsLeft > 0 ? body.waitSecondsLeft : 600;
        this.status.set({
          githubRepo: prev?.githubRepo ?? '',
          services: prev?.services,
          isRateLimited: true,
          waitSecondsLeft: wait,
        });
      }
      this.error.set(extractApiError(err, $localize`:@@feedback.err.api:Une erreur est survenue lors de la soumission.`));
    } finally {
      if (!this.destroyRef.destroyed) this.busy.set(false);
    }
  }
}
