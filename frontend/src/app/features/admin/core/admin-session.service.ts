import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { extractApiError } from '../../../core/http/api-error';
import { AdminApiService } from './admin-api.service';
import type { AdminSession } from './admin.models';

export interface AdminToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'danger' | 'warning' | 'info';
  /** Auto-dismiss duration in ms; `0` or `null` keeps the toast persistent until dismissed. */
  durationMs?: number | null;
}

function authUserKey(user: { id?: number | null; sub?: string | null; username?: string | null } | null): string | null {
  if (!user) return null;
  return `${user.id ?? ''}|${user.sub ?? ''}|${user.username ?? ''}`;
}

/** The card referential's sections come from Keycloak roles, not from the site's groups nor from being super admin. */
function isCardSection(section: string): boolean {
  return section.startsWith('cardref-');
}

@Service()
export class AdminSessionService {
  private readonly api = inject(AdminApiService);
  private readonly auth = inject(AuthService);

  private readonly state = signal<AdminSession | null>(null);
  private readonly loadingState = signal(false);
  private readonly errorState = signal<string | null>(null);
  private readonly toastState = signal<AdminToastMessage | null>(null);
  private inFlight: Promise<AdminSession | null> | null = null;
  private toastSeq = 0;

  readonly session = this.state.asReadonly();
  readonly loading = this.loadingState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly toast = this.toastState.asReadonly();

  readonly isTrueSuperAdmin = computed(() => this.state()?.isTrueSuperAdmin ?? false);
  readonly effective = computed(() => this.state()?.effective ?? null);
  readonly preview = computed(() => this.state()?.preview ?? null);
  readonly flags = computed(() => this.state()?.flags ?? null);

  constructor() {
    let lastUserKey = authUserKey(this.auth.user());
    effect(() => {
      const nextKey = authUserKey(this.auth.user());
      if (nextKey !== lastUserKey) {
        lastUserKey = nextKey;
        untracked(() => this.reset());
      }
    });
  }

  async ensureLoaded(force = false): Promise<AdminSession | null> {
    if (!force && this.state()) return this.state();
    if (!force && this.inFlight) return this.inFlight;

    this.loadingState.set(true);
    this.errorState.set(null);
    const req = this.api
      .getSession()
      .then((sess) => {
        if (this.inFlight === req) {
          this.state.set(sess);
        }
        return sess;
      })
      .catch((err: unknown) => {
        if (this.inFlight === req) {
          this.errorState.set(extractApiError(err, $localize`:@@admin.session.loadError:Impossible de charger la session d’administration.`));
          this.state.set(null);
        }
        return null;
      })
      .finally(() => {
        if (this.inFlight === req) {
          this.loadingState.set(false);
          this.inFlight = null;
        }
      });
    this.inFlight = req;
    return req;
  }

  async setPreviewGroup(groupId: number | null): Promise<boolean> {
    try {
      const next = await this.api.setPreviewGroup(groupId);
      this.state.set(next);
      return true;
    } catch (err: unknown) {
      this.notify(extractApiError(err, $localize`:@@admin.preview.error:Impossible de changer le mode aperçu.`), 'danger');
      return false;
    }
  }

  /** True if the user can view `section` (respecting `canReadonlyAll` and group preview). */
  hasSection(section: string): boolean {
    const s = this.state();
    if (!s || !s.effective.canAccessAdmin) return false;
    if (isCardSection(section)) return s.effective.sections.includes(section);
    if (s.isTrueSuperAdmin) return true;
    if (s.effective.canReadonlyAll) return true;
    return s.effective.sections.includes(section);
  }

  /** True if `section` is explicitly granted (needed for write capabilities). */
  hasExplicitSection(section: string): boolean {
    const s = this.state();
    if (!s || !s.effective.canAccessAdmin) return false;
    if (s.isTrueSuperAdmin && !isCardSection(section)) return true;
    return s.effective.sections.includes(section);
  }

  canCreate(section: string): boolean {
    const s = this.state();
    if (!s) return false;
    if (s.isTrueSuperAdmin) return true;
    return this.hasExplicitSection(section) && s.effective.canCreate;
  }

  canEdit(section: string): boolean {
    const s = this.state();
    if (!s) return false;
    if (s.isTrueSuperAdmin) return true;
    return this.hasExplicitSection(section) && s.effective.canEdit;
  }

  canPublish(section: string): boolean {
    const s = this.state();
    if (!s) return false;
    if (s.isTrueSuperAdmin) return true;
    return this.hasExplicitSection(section) && s.effective.canPublish;
  }

  canDelete(section: string): boolean {
    const s = this.state();
    if (!s) return false;
    if (s.isTrueSuperAdmin) return true;
    return this.hasExplicitSection(section) && s.effective.canDelete;
  }

  isFeatureActive(featureId: string): boolean {
    const s = this.state();
    if (!s) return true;
    return s.activeFeatures.includes(featureId);
  }

  notify(text: string, tone: AdminToastMessage['tone'] = 'success', durationMs?: number | null): void {
    this.toastState.set({ id: ++this.toastSeq, text, tone, ...(durationMs !== undefined ? { durationMs } : {}) });
  }

  dismissToast(id?: number): void {
    if (id !== undefined && this.toastState()?.id !== id) return;
    this.toastState.set(null);
  }

  reset(): void {
    this.state.set(null);
    this.loadingState.set(false);
    this.errorState.set(null);
    this.toastState.set(null);
    this.inFlight = null;
  }
}
